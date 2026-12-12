"""Phase 5.2/5.3/5.5 isolated experiments, never a production translation mode.

Subtitle Python: scripts/experiment_subtitle_translation.py --source ABS_JA_SRT
 --provider ABS_FROZEN_PROVIDER_PY --output ABS_NEW_DIRECTORY
Tests identical prompts and batch sizes 1/2/4/8, with strict IDs and full refinement.
Heuristic review flags are for human inspection, never selective-refinement defaults.
"""

import argparse
import hashlib
import importlib.util
import json
import os
from pathlib import Path
import re
import tempfile
import time

import requests

import diagnose_subtitle_phases as probe
from benchmark_subtitles import cues
from nassav.subtitles.asr_backend import gpu_lease
from nassav.subtitles.model_runtime import ScopedOllamaRuntime, SHARED_ENDPOINT
from nassav.subtitles.translation import checked_translation


def strict_batch_output(value, expected):
    rows = json.loads(value)
    if not isinstance(rows, list) or len(rows) != len(expected):
        raise ValueError("Batch cue count differs")
    result = {}
    for row in rows:
        if (
            not isinstance(row, dict)
            or set(row) != {"id", "text"}
            or not isinstance(row["id"], str)
            or row["id"] not in expected
            or row["id"] in result
        ):
            raise ValueError("Batch cue identity differs")
        text = checked_translation(row["text"])
        # Conservative language screen only; cannot prove semantic correctness.
        if re.search(r"[\u3040-\u30ff]", text) or not re.search(
            r"[\u3400-\u9fff]", text
        ):
            raise ValueError("Batch language requires individual fallback")
        result[row["id"]] = text
    if set(result) != set(expected):
        raise ValueError("Batch IDs missing")
    return result


def review_flags(source, translated):
    flags = []
    if set(re.findall(r"\d+(?:\.\d+)?", source)) != set(
        re.findall(r"\d+(?:\.\d+)?", translated)
    ):
        flags.append("numbers")
    if re.search(r"ない|ません|じゃない|なかった", source) and not re.search(
        r"不|沒|無|未|別", translated
    ):
        flags.append("possible_negation")
    if re.search(r"(.{4,}?)\1\1", translated):
        flags.append("possible_repetition")
    if re.search(r"[\u3040-\u30ff]", translated):
        flags.append("language_or_name")
    if len(translated) > max(60, len(source) * 3) or (
        len(source) > 12 and len(translated) < 3
    ):
        flags.append("length")
    return flags


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    for name in ("source", "provider", "output"):
        parser.add_argument("--" + name, type=Path, required=True)
    args = parser.parse_args()
    args.output = args.output.resolve()
    args.output.mkdir(parents=True, exist_ok=False)
    spec = importlib.util.spec_from_file_location("experiment_baseline", args.provider)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    records = cues(args.source)
    texts = [r["text"] for r in records]
    identity = module.model_identity(module.LARGE_MODEL)
    events = []
    original_post = requests.Session.post

    def post(session, url, *a, **kw):
        if not url.endswith("/api/chat"):
            return original_post(session, url, *a, **kw)
        began = time.perf_counter()
        response = original_post(session, url, *a, **kw)
        lines = response.iter_lines
        event = {
            "prompt_sha256": hashlib.sha256(
                kw["json"]["messages"][0]["content"].encode()
            ).hexdigest()
        }
        content = []

        def measured(*values, **options):
            try:
                for line in lines(*values, **options):
                    if line:
                        data = json.loads(line)
                        content.append(data.get("message", {}).get("content", ""))
                        if data.get("done"):
                            event.update(
                                {
                                    k: data.get(k)
                                    for k in (
                                        "prompt_eval_count",
                                        "prompt_eval_cached_count",
                                        "prompt_eval_duration",
                                        "eval_count",
                                        "eval_duration",
                                        "load_duration",
                                        "total_duration",
                                        "done_reason",
                                    )
                                }
                            )
                    yield line
            finally:
                event.update(
                    seconds=time.perf_counter() - began, content="".join(content)
                )
                events.append(event)

        response.iter_lines = measured
        return response

    requests.Session.post = post
    runtime_events = []
    runtime = ScopedOllamaRuntime(args.output / "server", runtime_events, parallel=1)
    lock_root = Path(
        os.environ.get(
            "NASSAV_SUBTITLE_GPU_LOCK_DIR",
            str(Path(tempfile.gettempdir()) / "nassav-subtitle-gpu"),
        )
    )
    rows = []
    with gpu_lease(lock_root, lambda: False, timeout=900):
        try:
            endpoint = runtime.open(module.LARGE_MODEL, identity, lambda: False)
            assert endpoint != SHARED_ENDPOINT
            provider = module.OllamaTranslationProvider(
                args.output / "unused-cache",
                identity=identity,
                model=module.LARGE_MODEL,
                context=True,
                refine=True,
                endpoint=endpoint,
            )

            def neighbors(index):
                return [
                    texts[i]
                    for i in range(max(0, index - 2), min(len(texts), index + 3))
                    if i != index
                ]

            # Identical prompt, model resident after first completion; no SQLite use.
            provider.refine = False
            with runtime.request_scope():
                for _ in range(2):
                    provider.translate_one(
                        texts[0], neighbors(0), "zh-TW", lambda: False
                    )
            probe.publish(args.output / "identical-prompts.json", events)
            events.clear()
            provider.refine = True
            for size in (1, 2, 4, 8):
                failures = []
                drafts = {}

                def one(index, draft=None):
                    request = provider.request
                    first = [True]

                    def capture(prompt, cancelled):
                        if first[0]:
                            first[0] = False
                            result = (
                                draft
                                if draft is not None
                                else request(prompt, cancelled)
                            )
                            drafts[records[index]["id"]] = result
                            return result
                        return request(prompt, cancelled)

                    provider.request = capture
                    try:
                        return provider.translate_one(
                            texts[index], neighbors(index), "zh-TW", lambda: False
                        )
                    finally:
                        provider.request = request

                def batch(indices):
                    if len(indices) == 1:
                        return {records[indices[0]]["id"]: one(indices[0])}
                    expected = [records[i]["id"] for i in indices]
                    prompt = (
                        "Translate every Japanese source into Traditional Chinese (Taiwan). "
                        "Return ONLY a JSON array of objects with exactly id and text. Preserve all IDs, one result per source. "
                        "Do not merge, omit, add or translate the background.\n"
                        + json.dumps(
                            [
                                {
                                    "id": records[i]["id"],
                                    "source": texts[i],
                                    "background": neighbors(i),
                                }
                                for i in indices
                            ],
                            ensure_ascii=False,
                        )
                    )
                    try:
                        response = provider.request(prompt, lambda: False)
                        translated = strict_batch_output(response, expected)
                    except ValueError as exc:
                        failures.append({"ids": expected, "reason": str(exc)})
                        middle = len(indices) // 2
                        return {**batch(indices[:middle]), **batch(indices[middle:])}
                    return {
                        records[i]["id"]: one(i, translated[records[i]["id"]])
                        for i in indices
                    }

                began = time.perf_counter()
                result = {}
                with runtime.request_scope():
                    for start in range(0, len(records), size):
                        result.update(
                            batch(list(range(start, min(len(records), start + size))))
                        )
                assert set(result) == {r["id"] for r in records}
                output = [dict(r, text=result[r["id"]]) for r in records]
                row = {
                    "batch_size": size,
                    "seconds": time.perf_counter() - began,
                    "requests": len(events),
                    "fallbacks": failures,
                    "outputs": output,
                    "drafts": drafts,
                    "human_review": "pending",
                    "heuristic_flags": {
                        r["id"]: review_flags(r["text"], drafts[r["id"]])
                        for r in records
                    },
                }
                rows.append(row)
                probe.publish(
                    args.output / f"batch-{size}.json", dict(row, events=list(events))
                )
                events.clear()
            probe.publish(
                args.output / "summary.json",
                {
                    "runs": rows,
                    "adopted": False,
                    "reason": "Structure/language screens cannot prove per-cue meaning or justify selective refinement; retain individual full refinement.",
                },
            )
        finally:
            runtime.close()
            probe.publish(args.output / "runtime.json", runtime_events)


if __name__ == "__main__":
    main()

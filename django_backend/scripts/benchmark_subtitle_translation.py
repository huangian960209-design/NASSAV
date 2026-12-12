"""Phase 5.0/5.1: frozen Japanese cues, no ASR, private Ollama only.

Subtitle Python: scripts/benchmark_subtitle_translation.py --sources ABS_PHASE4_MATRIX
 --output ABS_NEW_REPORT [--lengths 60 300 1800] [--parallel 1 2 4]
--provider ABS_PROVIDER_PY replays a retained baseline after deployment.
--context-tokens 2048|4096 and --flash-attention are private-only experiments.
Cold/warm refer to model residency; SQLite is bypassed for inference comparisons.
P4 is skipped if P2 is not fully GPU-resident or reports a resource failure.
"""

from concurrent.futures import FIRST_COMPLETED, ThreadPoolExecutor, wait
import argparse
import hashlib
import importlib.util
import json
import os
from pathlib import Path
import shutil
import threading
import time

import requests

import diagnose_subtitle_phases as probe
from benchmark_subtitles import cues
from nassav.subtitles.asr_backend import gpu_lease, free_vram
from nassav.subtitles.model_runtime import ScopedOllamaRuntime, SHARED_ENDPOINT


def publish(path, value):
    probe.publish(path, value)


def bounded(count, parallel, worker):
    """At most parallel tasks submitted, stable source indices and bounded queue."""
    result = [None] * count
    stop = threading.Event()
    with ThreadPoolExecutor(max_workers=parallel) as pool:
        cursor = 0
        active = {}
        try:
            while cursor < count or active:
                while cursor < count and len(active) < parallel:
                    active[pool.submit(worker, cursor, stop.is_set)] = cursor
                    cursor += 1
                done, _ = wait(active, return_when=FIRST_COMPLETED)
                for future in done:
                    index = active.pop(future)
                    result[index] = future.result()
        finally:
            stop.set()
            for future in active:
                future.cancel()
    return result


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--sources", type=Path, required=True)
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument("--provider", type=Path)
    parser.add_argument("--flash-attention", action="store_true")
    parser.add_argument(
        "--context-tokens", type=int, choices=(2048, 4096), default=4096
    )
    parser.add_argument("--lengths", type=int, nargs="+", default=[60, 300, 1800])
    parser.add_argument(
        "--parallel", type=int, nargs="+", default=[1, 2, 4], choices=[1, 2, 4]
    )
    args = parser.parse_args()
    args.output = args.output.resolve()
    args.output.mkdir(parents=True, exist_ok=False)
    original = (
        args.provider
        or Path(__file__).resolve().parents[1] / "nassav/subtitles/translation.py"
    )
    frozen = args.output / "provider.py"
    shutil.copy2(original, frozen)
    spec = importlib.util.spec_from_file_location("frozen_translation", frozen)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    identity = module.model_identity(module.LARGE_MODEL)
    publish(
        args.output / "identity.json",
        {
            "provider_sha256": hashlib.sha256(frozen.read_bytes()).hexdigest(),
            "model": module.LARGE_MODEL,
            "digest": identity,
            "prompt_version": module.PROMPT_VERSION,
            "options": {
                "temperature": 0,
                "num_ctx": args.context_tokens,
                "num_predict": 512,
                "num_thread": 8,
            },
            "context": True,
            "refine": True,
            "private_flash_attention": True if args.flash_attention else "unchanged",
            "source_matrix": str(args.sources),
        },
    )
    for seconds in args.lengths:
        source = args.sources / f"cold-{seconds}/sample.ja.srt"
        target = args.output / f"source-{seconds}.srt"
        shutil.copy2(source, target)
        evidence = list(
            (args.sources / f"cold-{seconds}/data/timing-cache").glob("*.json")
        )
        publish(
            args.output / f"source-{seconds}.json",
            {
                "sha256": hashlib.sha256(source.read_bytes()).hexdigest(),
                "cues": cues(source),
                "timing_evidence": {
                    p.name: hashlib.sha256(p.read_bytes()).hexdigest() for p in evidence
                },
            },
        )
    lock = threading.Lock()
    local = threading.local()
    post = requests.Session.post
    current_events = []
    concurrent = [0, 0]

    def measured_post(session, url, *values, **options):
        if not url.endswith("/api/chat"):
            return post(session, url, *values, **options)
        began = time.perf_counter()
        with lock:
            concurrent[0] += 1
            concurrent[1] = max(concurrent)
        event = {
            "cue_index": getattr(local, "index", None),
            "start": began,
            "kind": "refine"
            if options["json"]["messages"][0]["content"].startswith(
                "Translate the Japanese"
            )
            else "translation",
            "prompt_sha256": hashlib.sha256(
                options["json"]["messages"][0]["content"].encode()
            ).hexdigest(),
        }
        options["json"]["options"]["num_ctx"] = args.context_tokens
        # GPT-2 byte BPE: input UTF-8 bytes conservatively bound text tokens;
        # reserve 128 template tokens plus the unchanged 512-token output budget.
        if (
            args.context_tokens == 2048
            and len(options["json"]["messages"][0]["content"].encode()) + 128 + 512
            > 2048
        ):
            with lock:
                concurrent[0] -= 1
            raise ValueError(
                "2048 context cannot conservatively contain this request; no truncation allowed"
            )
        try:
            response = post(session, url, *values, **options)
        except BaseException:
            with lock:
                concurrent[0] -= 1
            raise
        lines = response.iter_lines

        def measured_lines(*a, **kw):
            try:
                for line in lines(*a, **kw):
                    if line:
                        event.setdefault(
                            "first_token_seconds", time.perf_counter() - began
                        )
                        payload = json.loads(line)
                        if payload.get("done"):
                            event.update(
                                {
                                    k: payload.get(k)
                                    for k in (
                                        "total_duration",
                                        "load_duration",
                                        "prompt_eval_count",
                                        "prompt_eval_cached_count",
                                        "prompt_eval_duration",
                                        "eval_count",
                                        "eval_duration",
                                        "done_reason",
                                    )
                                }
                            )
                    yield line
            finally:
                event["seconds"] = time.perf_counter() - began
                with lock:
                    concurrent[0] -= 1
                    current_events.append(event)

        response.iter_lines = measured_lines
        return response

    requests.Session.post = measured_post
    rows = []
    allow_four = True
    import tempfile

    lock_root = Path(
        os.environ.get(
            "NASSAV_SUBTITLE_GPU_LOCK_DIR",
            str(Path(tempfile.gettempdir()) / "nassav-subtitle-gpu"),
        )
    )
    for parallel in args.parallel:
        if parallel == 4 and not allow_four:
            publish(
                args.output / "parallel-4-skipped.json",
                {"reason": "P2 was not fully GPU-resident or had a resource failure"},
            )
            continue
        safe = True
        for seconds in args.lengths:
            work = args.output / f"p{parallel}-{seconds}"
            work.mkdir()
            records = cues(args.output / f"source-{seconds}.srt")
            texts = [r["text"] for r in records]
            runtime_events = []
            runtime = ScopedOllamaRuntime(
                work / "server",
                runtime_events,
                parallel=parallel,
                flash_attention=True if args.flash_attention else None,
            )
            with gpu_lease(lock_root, lambda: False, timeout=900):
                try:
                    endpoint = runtime.open(module.LARGE_MODEL, identity, lambda: False)
                    assert endpoint != SHARED_ENDPOINT, (
                        "Private ownership unavailable; shared settings never changed"
                    )
                    allocation = None
                    for temperature in ("cold", "resident"):
                        publish(
                            args.output / "status.json",
                            {
                                "state": "running",
                                "parallel": parallel,
                                "seconds": seconds,
                                "model": temperature,
                            },
                        )
                        current_events.clear()
                        concurrent[:] = [0, 0]
                        samples = []
                        finished = threading.Event()

                        def monitor():
                            while not finished.is_set():
                                samples.append(probe.system_sample())
                                finished.wait(1)

                        thread = threading.Thread(target=monitor, daemon=True)
                        thread.start()
                        start = time.perf_counter()

                        def worker(index, cancelled):
                            local.index = index
                            with requests.Session() as session:
                                session.trust_env = False
                                provider = module.OllamaTranslationProvider(
                                    work / temperature,
                                    identity=identity,
                                    model=module.LARGE_MODEL,
                                    context=True,
                                    refine=True,
                                    session=session,
                                    endpoint=endpoint,
                                )
                                if hasattr(provider, "stage_result"):
                                    provider.stage_result = (
                                        lambda phase, prompt, text, neighbors, target, cancelled: (
                                            provider.request(prompt, cancelled)
                                        )
                                    )
                                neighbors = [
                                    texts[i]
                                    for i in range(
                                        max(0, index - 2), min(len(texts), index + 3)
                                    )
                                    if i != index
                                ]
                                return provider.translate_one(
                                    texts[index], neighbors, "zh-TW", cancelled
                                )

                        try:
                            with runtime.request_scope():
                                output = bounded(len(texts), parallel, worker)
                        finally:
                            finished.set()
                            thread.join(timeout=5)
                        elapsed = time.perf_counter() - start
                        with requests.Session() as session:
                            session.trust_env = False
                            allocation = session.get(
                                endpoint + "/api/ps", timeout=5
                            ).json()
                        full_gpu = bool(allocation.get("models")) and all(
                            m.get("size_vram", 0) >= m.get("size", 1) * 0.99
                            for m in allocation["models"]
                        )
                        safe = safe and full_gpu
                        events = list(current_events)
                        row = {
                            "parallel": parallel,
                            "seconds": seconds,
                            "model_residency": temperature,
                            "wall_seconds": elapsed,
                            "cue_count": len(texts),
                            "cues_per_second": len(texts) / elapsed,
                            "requests": len(events),
                            "observed_client_concurrency": concurrent[1],
                            "full_gpu": full_gpu,
                            "allocation": allocation,
                            "server_queue_seconds": None,
                            "stage_active_seconds": {
                                kind: sum(
                                    e["seconds"] for e in events if e["kind"] == kind
                                )
                                for kind in ("translation", "refine")
                            },
                            "prompt_eval_seconds": sum(
                                (e.get("prompt_eval_duration") or 0) / 1e9
                                for e in events
                            ),
                            "generation_seconds": sum(
                                (e.get("eval_duration") or 0) / 1e9 for e in events
                            ),
                            "tokens": sum(e.get("eval_count") or 0 for e in events),
                        }
                        assert len(output) == len(records) and all(output)
                        case = work / temperature
                        case.mkdir(exist_ok=True)
                        publish(case / "events.json", events)
                        publish(case / "telemetry.json", samples)
                        publish(
                            case / "output.json",
                            [
                                dict(r, text=t)
                                for r, t in zip(records, output, strict=True)
                            ],
                        )
                        publish(case / "result.json", row)
                        rows.append(row)
                        publish(args.output / "summary.json", {"runs": rows})
                        print(
                            parallel,
                            seconds,
                            temperature,
                            round(elapsed, 3),
                            "full_gpu",
                            full_gpu,
                            flush=True,
                        )
                        if not full_gpu:
                            break
                except (requests.RequestException, ValueError) as exc:
                    safe = False
                    publish(
                        work / "failure.json",
                        {"error": type(exc).__name__, "message": str(exc)},
                    )
                finally:
                    runtime.close()
                    publish(work / "runtime.json", runtime_events)
            if not safe:
                break
        if parallel == 2:
            sizes = {
                p: max(
                    (
                        m.get("size_vram", 0)
                        for r in rows
                        if r["parallel"] == p
                        for m in r["allocation"].get("models", [])
                    ),
                    default=0,
                )
                for p in (1, 2)
            }
            projected = sizes[2] + max(0, sizes[2] - sizes[1]) * 2
            available = free_vram()
            allow_four = (
                safe
                and sizes[1] > 0
                and sizes[2] > 0
                and available is not None
                and available - projected / 2**20 >= 512
            )
            publish(
                args.output / "p4-capacity.json",
                {
                    "p1_bytes": sizes[1],
                    "p2_bytes": sizes[2],
                    "projected_p4_bytes": projected,
                    "available_mib": available,
                    "allowed": allow_four,
                },
            )
    publish(
        args.output / "status.json",
        {
            "state": "complete",
            "notes": "load_duration is a request timing, not a reload counter; queue latency is not separately observable.",
        },
    )


if __name__ == "__main__":
    main()

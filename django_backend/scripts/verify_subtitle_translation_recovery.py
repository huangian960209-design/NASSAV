"""Real Phase 5 translation cancellation/crash/cache recovery; never publishes SRT.

Subtitle Python: scripts/verify_subtitle_translation_recovery.py --source ABS_JA_SRT
 --output ABS_NEW_DIRECTORY
Internal --child/--data run isolated draft/review cancellation and parent-crash cases.
Uses first three frozen source cues, unchanged neighbors across each attempt/resume.
"""

import argparse
import hashlib
import json
import os
from pathlib import Path
import sqlite3
import subprocess
import sys
import tempfile
import threading
import time

import requests

import diagnose_subtitle_phases as probe
from benchmark_subtitles import cues
from benchmark_subtitle_checkpoints import alive
from nassav.subtitles.asr_backend import gpu_lease
from nassav.subtitles.model_runtime import ScopedOllamaRuntime, SHARED_ENDPOINT
from nassav.subtitles.translation import (
    OllamaTranslationProvider,
    LARGE_MODEL,
    model_identity,
)


def contents(data):
    path = data / "context-translations.sqlite3"
    if not path.exists():
        return {}
    with sqlite3.connect(path) as cache:
        return dict(cache.execute("SELECT key,text FROM translations"))


def child(args):
    args.output.mkdir(parents=True, exist_ok=True)
    texts = [r["text"] for r in cues(args.source)[:3]]
    cancel = threading.Event()
    events = []

    class Session(requests.Session):
        def post(self, url, *values, **options):
            response = super().post(url, *values, **options)
            review = options["json"]["messages"][0]["content"].startswith(
                "Translate the Japanese"
            )
            original = response.iter_lines

            def lines(*a, **kw):
                for line in original(*a, **kw):
                    if line and review and args.child == "review-cancel":
                        message = json.loads(line).get("message", {}).get("content")
                        if message:
                            cancel.set()
                    yield line

            response.iter_lines = lines
            return response

    session = Session()
    session.trust_env = False
    provider = OllamaTranslationProvider(
        args.data,
        identity=model_identity(LARGE_MODEL),
        model=LARGE_MODEL,
        context=True,
        refine=True,
        session=session,
    )
    # Isolate stage persistence from parallel scheduling in these recovery cases.
    provider.parallel = 1
    original = provider.stage_result

    def staged(phase, *values):
        result = original(phase, *values)
        if phase == "draft" and args.child == "draft-cancel":
            cancel.set()
        if (phase == "draft" and args.child == "crash-draft") or (
            phase == "refine" and args.child == "crash-refine"
        ):
            os._exit(91)
        return result

    provider.stage_result = staged
    runtime = ScopedOllamaRuntime(args.output / "server", events, parallel=1)
    lock_root = Path(
        os.environ.get(
            "NASSAV_SUBTITLE_GPU_LOCK_DIR",
            str(Path(tempfile.gettempdir()) / "nassav-subtitle-gpu"),
        )
    )
    code = 0
    with gpu_lease(lock_root, lambda: False, timeout=900):
        try:
            endpoint = runtime.open(LARGE_MODEL, provider.identity, lambda: False)
            assert endpoint != SHARED_ENDPOINT
            provider.endpoint = endpoint
            probe.publish(
                args.output / "instance.json",
                {"pid": runtime.process.pid, "endpoint": endpoint},
            )
            try:
                with runtime.request_scope():
                    output = provider.translate(
                        texts, "ja", "zh-TW", lambda *a: None, cancel.is_set
                    )
                result = {
                    "output": output,
                    "stats": provider.report(),
                    "state": "complete",
                }
            except InterruptedError:
                code = 10
                result = {"stats": provider.report(), "state": "cancelled"}
            probe.publish(args.output / "result.json", result)
        finally:
            runtime.close()
            session.close()
            probe.publish(args.output / "runtime.json", events)
    raise SystemExit(code)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--source", type=Path, required=True)
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument(
        "--child",
        choices=(
            "normal",
            "draft-cancel",
            "review-cancel",
            "crash-draft",
            "crash-refine",
        ),
    )
    parser.add_argument("--data", type=Path)
    args = parser.parse_args()
    if args.child:
        child(args)
        return
    args.output = args.output.resolve()
    args.output.mkdir(parents=True, exist_ok=False)
    rows = []

    def run(scenario, work, data):
        work.mkdir()
        command = [
            sys.executable,
            "-u",
            __file__,
            "--source",
            str(args.source),
            "--output",
            str(work),
            "--data",
            str(data),
            "--child",
            scenario,
        ]
        with (work / "run.log").open("wb") as log:
            process = subprocess.run(
                command, stdout=log, stderr=log, creationflags=probe.FLAGS, timeout=180
            )
        expected = (
            91
            if scenario.startswith("crash-")
            else 10
            if scenario.endswith("cancel")
            else 0
        )
        assert process.returncode == expected, (scenario, process.returncode)
        instance = json.loads((work / "instance.json").read_text(encoding="utf-8"))
        deadline = time.monotonic() + 10
        while alive(instance["pid"]) and time.monotonic() < deadline:
            time.sleep(0.1)
        assert not alive(instance["pid"]), (
            "Private model server survived owning process"
        )
        return (
            json.loads((work / "result.json").read_text(encoding="utf-8"))
            if scenario == "normal"
            else None
        )

    for scenario in ("draft-cancel", "review-cancel", "crash-draft", "crash-refine"):
        work = args.output / scenario
        work.mkdir()
        data = work / "data"
        run(scenario, work / "interrupted", data)
        before = contents(data)
        assert before and all("-v1:" in key for key in before), (
            "No partially refined final row may be published"
        )
        probe.publish(
            work / "before.json",
            {
                key: hashlib.sha256(text.encode()).hexdigest()
                for key, text in before.items()
            },
        )
        resumed = run("normal", work / "resume", data)
        after = contents(data)
        assert all(after[key] == value for key, value in before.items())
        assert resumed["stats"]["http_requests"] == 6 - len(before)
        cached = run("normal", work / "complete-hit", data)
        assert (
            cached["stats"]["http_requests"] == 0 and cached["stats"]["final_hits"] == 3
        )
        assert cached["output"] == resumed["output"]
        row = {
            "case": scenario,
            "retained_stages": len(before),
            "resume_http_requests": resumed["stats"]["http_requests"],
            "unchanged_retained_stages": True,
            "complete_hit_http_requests": 0,
            "private_children_released": True,
        }
        rows.append(row)
        probe.publish(args.output / "summary.json", {"runs": rows})
        print(json.dumps(row), flush=True)
    probe.publish(args.output / "status.json", {"state": "complete"})


if __name__ == "__main__":
    main()

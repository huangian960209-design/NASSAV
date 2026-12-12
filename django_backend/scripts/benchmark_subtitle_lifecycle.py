"""Phase 4A: isolated shared/release/dynamic full-pipeline comparisons.

Usage (subtitle Python): scripts/benchmark_subtitle_lifecycle.py
 --samples ABS_PHASE12_REPORT --models ABS_ENGINE_DATA --output ABS_NEW_REPORT
 [--quick] (60s only; not a substitute for the full length matrix)
Preserves production captions, shared Ollama models, weights and quality settings.
"""

import argparse
import hashlib
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import time

import diagnose_subtitle_phases as probe


def code_identity():
    folder = Path(__file__).resolve().parents[1] / "nassav/subtitles"
    return {
        name: hashlib.sha256((folder / name).read_bytes()).hexdigest()
        for name in (
            "asr_backend.py",
            "model_runtime.py",
            "translation.py",
            "runner.py",
            "pipeline.py",
            "timing_evidence.py",
            "segmentation.py",
            "presentation.py",
            "advanced.py",
        )
        if (folder / name).is_file()
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    for name in ("samples", "models", "output"):
        parser.add_argument("--" + name, type=Path, required=True)
    parser.add_argument("--quick", action="store_true")
    args = parser.parse_args()
    args.output = args.output.resolve()
    args.output.mkdir(parents=True, exist_ok=False)
    frozen = code_identity()
    probe.publish(args.output / "code.json", frozen)
    rows = []

    def run(policy, seconds, mode, label):
        assert code_identity() == frozen, "Code changed during the policy comparison"
        name = f"{policy}-{seconds}-{label}"
        work = args.output / name
        work.mkdir()
        data = work / "data"
        for directory in ("models", "whisper"):
            for source in (args.models / "subtitle_tools" / directory).rglob("*"):
                if source.is_file():
                    target = (
                        data
                        / "subtitle_tools"
                        / source.relative_to(args.models / "subtitle_tools")
                    )
                    target.parent.mkdir(parents=True, exist_ok=True)
                    os.link(source, target)
        audio = args.samples / f"{seconds}-cold/sample.wav"
        shutil.copy2(audio, work / "sample.wav")
        probe.publish(
            work / "manifest.json",
            {
                "audio_sha256": hashlib.sha256(audio.read_bytes()).hexdigest(),
                "policy": policy,
                "seconds": seconds,
                "mode": mode,
                "quality": "extreme",
                "model": "nassav-hymt3:7b-q4",
                "context": True,
                "refine": True,
                "rerecognize": True,
                "shared_before": probe.api("ps"),
            },
        )
        command = [
            sys.executable,
            "-u",
            str(Path(probe.__file__).resolve()),
            "--child",
            "--video",
            str(work / "sample.wav"),
            "--work",
            str(work),
            "--data",
            str(data),
            "--mode",
            mode,
            "--quality",
            "extreme",
            "--translation",
            "hy-mt3-7b",
            "--context",
            "yes",
            "--refine",
            "yes",
            "--rerecognize",
            "yes",
            "--asr-backend",
            "cuda",
            "--cuda-runtime",
            str(args.models / "subtitle_tools/whisper-cuda/v1.9.1/Release"),
            "--model-lifecycle",
            policy,
        ]
        probe.publish(args.output / "status.json", {"state": "running", "run": name})
        with (work / "run.log").open("wb") as log:
            process = subprocess.Popen(
                command, stdout=log, stderr=log, creationflags=probe.FLAGS
            )
            telemetry = []
            while process.poll() is None:
                telemetry.append(probe.system_sample())
                time.sleep(2)
        probe.publish(work / "telemetry.json", telemetry)
        probe.publish(work / "exit.json", {"exit_code": process.returncode})
        if process.returncode:
            raise RuntimeError("Lifecycle benchmark failed: " + name)
        result = json.loads((work / "result.json").read_text(encoding="utf-8"))
        assert not result.get("error") and not result.get("no_speech"), name
        metrics = json.loads((work / "measurements.json").read_text(encoding="utf-8"))
        if policy != "shared":
            assert any(
                e.get("owned") is True and e.get("phase") == "model_runtime"
                for e in result["asr"]["events"]
            ), name
            assert any(
                e.get("unload_confirmed") is True for e in result["asr"]["events"]
            ), name
        row = {
            "run": name,
            "total_seconds": metrics["total_seconds"],
            "asr": result["asr"],
            "stages": metrics["inclusive_seconds"],
            "tracks": result.get("tracks"),
            "timing": result.get("timing"),
        }
        rows.append(row)
        probe.publish(args.output / "summary.json", {"runs": rows})
        print(name, round(metrics["total_seconds"], 3), flush=True)
        assert code_identity() == frozen, "Code changed during the policy comparison"

    lengths = [60] if args.quick else [60, 300, 1800]
    for length in lengths:
        run("shared", length, "zh", "baseline")
    for index in (1, 2):
        run("shared", 60, "all", f"consecutive-{index}")
    # Demonstrate that a shared resident model is not touched by the manager.
    from nassav.subtitles.model_runtime import ScopedOllamaRuntime, SHARED_ENDPOINT
    from nassav.subtitles.translation import model_identity, LARGE_MODEL

    before = probe.api("ps")
    events = []
    runtime = ScopedOllamaRuntime(args.output / "foreign-probe", events)
    assert (
        runtime.open(LARGE_MODEL, model_identity(LARGE_MODEL), lambda: False)
        == SHARED_ENDPOINT
    )
    runtime.close()
    after = probe.api("ps")
    assert {m["digest"] for m in before["models"]} == {
        m["digest"] for m in after["models"]
    }
    probe.publish(
        args.output / "foreign-model.json",
        {"before": before, "after": after, "events": events},
    )
    began = time.monotonic()
    while probe.api("ps").get("models"):
        if time.monotonic() - began > 120:
            raise TimeoutError(
                "Shared models remain resident; no model was forcibly unloaded"
            )
        probe.publish(args.output / "status.json", {"state": "waiting_shared_expiry"})
        time.sleep(2)
    for policy in ("release", "dynamic"):
        for index in (1, 2):
            run(policy, 60, "all", f"consecutive-{index}")
    for length in lengths:
        run("dynamic", length, "zh", "comparison")
    probe.publish(args.output / "status.json", {"state": "complete"})


if __name__ == "__main__":
    main()

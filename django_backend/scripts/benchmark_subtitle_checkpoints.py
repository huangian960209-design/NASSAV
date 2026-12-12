"""Phase 4C isolated native cold/cache/cancel/crash and batch-size comparison.

Subtitle Python: scripts/benchmark_subtitle_checkpoints.py --samples ABS_PHASE12
 --models ABS_ENGINE_DATA --output ABS_NEW_REPORT [--quick]
 [--legacy-recovery ABS_OLD_RECOVERY_PY] (use retained v1 after deployment)
Full run uses 60/300/1800s PCM; quick uses 60s and cannot replace full acceptance.
Internal --scenario/--batch-size/--child are diagnostic-only, never production settings.
"""

import argparse
import ctypes
from ctypes import wintypes
import hashlib
import importlib.util
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import time

import diagnose_subtitle_phases as probe


def child(arguments, scenario, size):
    work = Path(arguments[arguments.index("--work") + 1])

    def prepare(engine):
        engine.WHISPER_BATCH_SIZE = size
        wait = engine._wait_for_process

        def record(process, *args, **kwargs):
            with (work / "native-pids.jsonl").open("a", encoding="utf-8") as stream:
                stream.write(json.dumps({"pid": process.pid}) + "\n")
            return wait(process, *args, **kwargs)

        engine._wait_for_process = record
        if scenario == "legacy-cancel":
            path = Path(os.environ["NASSAV_DIAGNOSTIC_LEGACY_RECOVERY"])
            name = "nassav.subtitles.recognition_recovery"
            spec = importlib.util.spec_from_file_location(name, path)
            module = importlib.util.module_from_spec(spec)
            sys.modules[name] = module
            spec.loader.exec_module(module)
        elif scenario == "crash":
            from nassav.subtitles.checkpoints import VerifiedWindowStore

            save = VerifiedWindowStore.save

            def crash(self, *args, **kwargs):
                save(self, *args, **kwargs)
                os._exit(91)

            VerifiedWindowStore.save = crash

    probe.child(arguments, prepare_engine=prepare)


def alive(pid):
    api = ctypes.WinDLL("kernel32", use_last_error=True)
    api.OpenProcess.restype = wintypes.HANDLE
    api.OpenProcess.argtypes = [wintypes.DWORD, wintypes.BOOL, wintypes.DWORD]
    api.WaitForSingleObject.argtypes = [wintypes.HANDLE, wintypes.DWORD]
    api.CloseHandle.argtypes = [wintypes.HANDLE]
    handle = api.OpenProcess(0x00100000, False, pid)
    if not handle:
        return False
    try:
        return api.WaitForSingleObject(handle, 0) == 258
    finally:
        api.CloseHandle(handle)


def identity():
    root = Path(__file__).resolve().parents[1] / "nassav/subtitles"
    return {
        n: hashlib.sha256((root / n).read_bytes()).hexdigest()
        for n in (
            "recognition_recovery.py",
            "checkpoints.py",
            "asr_backend.py",
            "model_runtime.py",
            "runner.py",
            "translation.py",
            "pipeline.py",
            "alignment.py",
            "timing_evidence.py",
            "segmentation.py",
            "advanced.py",
            "presentation.py",
        )
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    for name in ("samples", "models", "output"):
        parser.add_argument("--" + name, type=Path)
    parser.add_argument("--quick", action="store_true")
    parser.add_argument("--legacy-recovery", type=Path)
    parser.add_argument("--scenario", default="normal")
    parser.add_argument("--batch-size", type=int, choices=(1, 8, 180), default=180)
    parser.add_argument("--child", nargs=argparse.REMAINDER)
    args = parser.parse_args()
    if args.child:
        child(args.child, args.scenario, args.batch_size)
        return
    assert args.samples and args.models and args.output
    args.output = args.output.resolve()
    args.output.mkdir(parents=True, exist_ok=False)
    frozen = identity()
    probe.publish(args.output / "code.json", frozen)
    # Retain the actual previously deployed recovery code as the cancellation control.
    installed = args.legacy_recovery or Path(
        r"C:\Users\huang\AppData\Local\NASSAV\runtime\0.2.0\backend\app/nassav/subtitles/recognition_recovery.py"
    )
    legacy = args.output / "legacy-recovery.py"
    shutil.copy2(installed, legacy)
    rows = []

    def run(name, seconds, *, data=None, size=180, scenario="normal", mode="zh"):
        assert identity() == frozen, "Code changed during checkpoint measurement"
        work = args.output / name
        work.mkdir()
        data = data or work / "data"
        if not data.exists():
            for folder in ("models", "whisper"):
                for source in (args.models / "subtitle_tools" / folder).rglob("*"):
                    if source.is_file():
                        target = (
                            data
                            / "subtitle_tools"
                            / source.relative_to(args.models / "subtitle_tools")
                        )
                        target.parent.mkdir(parents=True, exist_ok=True)
                        os.link(source, target)
        sample = args.samples / f"{seconds}-cold/sample.wav"
        shutil.copy2(sample, work / "sample.wav")
        before = {
            p.name: hashlib.sha256(p.read_bytes()).hexdigest()
            for p in (data / "recognition-windows").glob("*.json")
        }
        probe.publish(work / "checkpoint-snapshot.json", before)
        probe.publish(
            work / "manifest.json",
            {
                "audio_sha256": hashlib.sha256(sample.read_bytes()).hexdigest(),
                "batch_size": size,
                "scenario": scenario,
                "quality": "extreme",
                "translation": "hy-mt3-7b",
                "context": True,
                "refine": True,
                "rerecognize": True,
                "checkpoints_before": len(before),
            },
        )
        command = [
            sys.executable,
            "-u",
            __file__,
            "--scenario",
            scenario,
            "--batch-size",
            str(size),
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
            "dynamic",
        ]
        env = dict(os.environ, NASSAV_DIAGNOSTIC_LEGACY_RECOVERY=str(legacy))
        probe.publish(args.output / "status.json", {"state": "running", "run": name})
        telemetry = []
        began = time.monotonic()
        with (work / "run.log").open("wb") as log:
            process = subprocess.Popen(
                command, stdout=log, stderr=log, env=env, creationflags=probe.FLAGS
            )
            next_sample = 0
            while process.poll() is None:
                now = time.monotonic()
                if now >= next_sample:
                    telemetry.append(probe.system_sample())
                    next_sample = now + 2
                if scenario == "cancel" and list(
                    (data / "recognition-windows").glob("*.json")
                ):
                    (work / "cancel").touch()
                if scenario == "legacy-cancel" and next(
                    work.rglob("island-*.wav.json"), None
                ):
                    (work / "cancel").touch()
                time.sleep(0.1)
        elapsed = time.monotonic() - began
        probe.publish(work / "telemetry.json", telemetry)
        after = {p.name for p in (data / "recognition-windows").glob("*.json")}
        assert all(
            hashlib.sha256(
                (data / "recognition-windows" / name).read_bytes()
            ).hexdigest()
            == sha
            for name, sha in before.items()
        ), "A previously completed checkpoint changed during resume"
        pids = [
            json.loads(line)["pid"]
            for line in (work / "native-pids.jsonl").read_text().splitlines()
        ]
        deadline = time.monotonic() + 10
        while any(alive(p) for p in pids) and time.monotonic() < deadline:
            time.sleep(0.1)
        assert not any(alive(p) for p in pids), (
            "Owned native child survived runner exit"
        )
        row = {
            "run": name,
            "outer_seconds": elapsed,
            "exit_code": process.returncode,
            "checkpoints_before": len(before),
            "checkpoints_after": len(after),
            "native_children_released": True,
            "retained_checkpoints_unchanged": True,
        }
        if scenario in ("cancel", "legacy-cancel", "crash"):
            assert process.returncode != 0
            assert len(after) == 0 if scenario == "legacy-cancel" else len(after) >= 1
        else:
            assert process.returncode == 0, name
            result = json.loads((work / "result.json").read_text(encoding="utf-8"))
            assert not result.get("error") and not result.get("no_speech"), result
            metrics = json.loads(
                (work / "measurements.json").read_text(encoding="utf-8")
            )
            row.update(
                total_seconds=metrics["total_seconds"],
                stages=metrics["inclusive_seconds"],
                counts=metrics["counts"],
                asr=result["asr"],
                timing=result["timing"],
            )
        rows.append(row)
        probe.publish(args.output / "summary.json", {"runs": rows})
        print(name, round(elapsed, 3), "checkpoints", len(after), flush=True)
        assert identity() == frozen
        return data

    lengths = [60] if args.quick else [60, 300, 1800]
    for seconds in lengths:
        data = run(f"cold-{seconds}", seconds)
        run(f"cached-{seconds}", seconds, data=data)
        for lang in ("ja", "zh-TW"):
            assert (args.output / f"cold-{seconds}/sample.{lang}.srt").read_bytes() == (
                args.output / f"cached-{seconds}/sample.{lang}.srt"
            ).read_bytes()
    seconds = 60 if args.quick else 300
    run("legacy-cancel", seconds, scenario="legacy-cancel")
    for scenario in ("cancel", "crash"):
        data = run(scenario, seconds, scenario=scenario)
        run(scenario + "-resume", seconds, data=data)
        comparison = {}
        for lang in ("ja", "zh-TW"):
            comparison[lang] = (
                args.output / f"cold-{seconds}/sample.{lang}.srt"
            ).read_bytes() == (
                args.output / f"{scenario}-resume/sample.{lang}.srt"
            ).read_bytes()
        probe.publish(
            args.output / (scenario + "-independent-comparison.json"),
            {
                "byte_equal": comparison,
                "note": "Independent ASR attempts can differ; preserved checkpoints must remain byte-identical. Human quality review remains required.",
            },
        )
    for size in (8, 1):
        run(f"batch-{size}", seconds, size=size, mode="ja")
    probe.publish(args.output / "status.json", {"state": "complete"})


if __name__ == "__main__":
    main()

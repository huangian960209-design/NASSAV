"""Phase 5 integration on frozen ASR output; ASR invocation is forbidden.

Subtitle Python: scripts/benchmark_subtitle_translation_pipeline.py --sources ABS_PHASE4_MATRIX
 --models ABS_ENGINE_DATA --legacy-provider ABS_PHASE4_PROVIDER_PY --output ABS_NEW_REPORT
Compares old/new translation cold/full-hit, new partial stages and multilingual output.
--variants legacy|new, --lengths 60 300 1800, --cold-only limit repeat validation.
Internal --child/--variant/--legacy-provider select the isolated runner adapter.
"""

import argparse
import hashlib
import importlib.util
import json
import os
from pathlib import Path
import shutil
import sqlite3
import subprocess
import sys
import time

import diagnose_subtitle_phases as probe
from benchmark_subtitles import cues


def child(arguments, variant, legacy):
    def prepare(engine):
        def forbidden(*a, **kw):
            raise AssertionError(
                "ASR is unchanged and forbidden in Phase 5 integration"
            )

        engine._run_recognition = forbidden
        if variant == "legacy":
            name = "nassav.subtitles.translation"
            spec = importlib.util.spec_from_file_location(name, legacy)
            module = importlib.util.module_from_spec(spec)
            sys.modules[name] = module
            spec.loader.exec_module(module)
            module.OllamaTranslationProvider.report = lambda self: {
                "legacy_final_only": True
            }
            import nassav.subtitles

            nassav.subtitles.translation = module

    probe.child(arguments, prepare_engine=prepare)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    for name in ("sources", "models", "legacy-provider", "output"):
        parser.add_argument("--" + name, type=Path)
    parser.add_argument("--variant", choices=("legacy", "new"), default="new")
    parser.add_argument(
        "--variants", nargs="+", choices=("legacy", "new"), default=["legacy", "new"]
    )
    parser.add_argument(
        "--lengths",
        nargs="+",
        type=int,
        choices=(60, 300, 1800),
        default=[60, 300, 1800],
    )
    parser.add_argument("--cold-only", action="store_true")
    parser.add_argument("--child", nargs=argparse.REMAINDER)
    args = parser.parse_args()
    if args.child:
        child(args.child, args.variant, args.legacy_provider)
        return
    assert args.sources and args.models and args.legacy_provider and args.output
    args.output = args.output.resolve()
    args.output.mkdir(parents=True, exist_ok=False)
    rows = []

    def run(variant, seconds, label, *, data=None, mode="zh"):
        work = args.output / f"{variant}-{seconds}-{label}"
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
        original = args.sources / f"cold-{seconds}"
        for filename in ("sample.wav", "sample.ja.srt", "sample.uav-subtitles.json"):
            shutil.copy2(original / filename, work / filename)
        # Only a byte-identical, trusted fixed sample and its owned provenance are copied.
        source_sha = hashlib.sha256((work / "sample.ja.srt").read_bytes()).hexdigest()
        assert (
            hashlib.sha256((work / "sample.wav").read_bytes()).hexdigest()
            == hashlib.sha256((original / "sample.wav").read_bytes()).hexdigest()
        )
        manifest = json.loads(
            (work / "sample.uav-subtitles.json").read_text(encoding="utf-8")
        )
        manifest["tracks"] = {"ja": manifest["tracks"]["ja"]}
        assert manifest["tracks"]["ja"]["srt_sha256"] == source_sha
        probe.publish(work / "sample.uav-subtitles.json", manifest)
        for cache in (original / "data/timing-cache").glob("*.json"):
            value = json.loads(cache.read_text(encoding="utf-8"))
            key = hashlib.sha256(
                str((work / "sample.wav").resolve()).encode()
            ).hexdigest()
            (data / "timing-cache").mkdir(parents=True, exist_ok=True)
            probe.publish(data / "timing-cache" / f"{key}.json", value)
        command = [
            sys.executable,
            "-u",
            __file__,
            "--variant",
            variant,
            "--legacy-provider",
            str(args.legacy_provider),
            "--child",
            "--video",
            str(work / "sample.wav"),
            "--work",
            str(work),
            "--data",
            str(data),
            "--mode",
            mode,
            "--operation",
            "retranslate",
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
            "auto",
            "--model-lifecycle",
            "dynamic",
        ]
        probe.publish(
            args.output / "status.json", {"state": "running", "case": work.name}
        )
        with (work / "run.log").open("wb") as log:
            process = subprocess.Popen(
                command, stdout=log, stderr=log, creationflags=probe.FLAGS
            )
            samples = []
            while process.poll() is None:
                samples.append(probe.system_sample())
                time.sleep(1)
        probe.publish(work / "telemetry.json", samples)
        assert process.returncode == 0, work.name
        result = json.loads((work / "result.json").read_text(encoding="utf-8"))
        assert not result.get("error") and not result.get("no_speech"), result
        metrics = json.loads((work / "measurements.json").read_text(encoding="utf-8"))
        assert not metrics["counts"].get("_run_recognition") and not metrics[
            "counts"
        ].get("_run_whisper_cli_batch")
        assert (
            hashlib.sha256((work / "sample.ja.srt").read_bytes()).hexdigest()
            == source_sha
        )
        source = [(r["id"], r["timing"]) for r in cues(work / "sample.ja.srt")]
        for lang in ("en", "zh-TW") if mode == "all" else ("zh-TW",):
            assert [
                (r["id"], r["timing"]) for r in cues(work / f"sample.{lang}.srt")
            ] == source
        row = {
            "case": work.name,
            "runner_seconds": metrics["total_seconds"],
            "new_requests": metrics["counts"].get("translation_requests", 0),
            "translation_cache": result.get("translation_cache"),
            "asr_calls": 0,
            "source_unchanged": True,
            "ids_and_timing_unchanged": True,
            "stages": metrics["inclusive_seconds"],
            "asr": result["asr"],
        }
        rows.append(row)
        probe.publish(args.output / "summary.json", {"runs": rows})
        print(
            work.name,
            round(row["runner_seconds"], 3),
            "requests",
            row["new_requests"],
            flush=True,
        )
        return data

    for seconds in args.lengths:
        for variant in args.variants:
            data = run(variant, seconds, "cold")
            if args.cold_only:
                continue
            run(variant, seconds, "complete-hit", data=data)
            a = args.output / f"{variant}-{seconds}-cold/sample.zh-TW.srt"
            b = args.output / f"{variant}-{seconds}-complete-hit/sample.zh-TW.srt"
            assert a.read_bytes() == b.read_bytes()
            if variant == "new" and seconds == 1800:
                with sqlite3.connect(data / "context-translations.sqlite3") as cache:
                    cache.execute(
                        "DELETE FROM translations WHERE key NOT LIKE '%-v1:%'"
                    )
                    cache.execute(
                        "DELETE FROM translations WHERE key=(SELECT key FROM translations WHERE key LIKE 'refine-v1:%' LIMIT 1)"
                    )
                run(variant, seconds, "partial-stage", data=data)
                assert rows[-1]["new_requests"] == 1
    if not args.cold_only and "new" in args.variants and 60 in args.lengths:
        run("new", 60, "multilingual", mode="all")
    probe.publish(
        args.output / "status.json", {"state": "complete", "asr_retested": False}
    )


if __name__ == "__main__":
    main()

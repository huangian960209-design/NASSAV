"""Read-only Phase 1/2 probes and isolated 60/300/1800s cold/warm benchmarks.

Usage: .subtitle-venv/Scripts/python.exe scripts/diagnose_subtitle_phases.py
       --video ABS_VIDEO --models ABS_ENGINE_DATA --output ABS_REPORT_DIR
       [--database ABS_SQLITE] [--lengths 60 300 1800] [--child ARGS...]
       [--asr-backend cpu|cuda|auto] [--cuda-runtime ABS_VERIFIED_RUNTIME]
       --summarize ABS_REPORT_DIR
       --translation-startup --output ABS_REPORT_DIR
       --extract-only --video ABS_VIDEO --output ABS_REPORT_DIR
No production code, settings, model weights or subtitles are changed.
"""

import argparse
import ctypes
import functools
import hashlib
import importlib.metadata
import json
import os
from pathlib import Path
import runpy
import sqlite3
import subprocess
import sys
import time
import urllib.request
import wave

BACKEND = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(BACKEND))
FLAGS = getattr(subprocess, "CREATE_NO_WINDOW", 0)


def api(endpoint, base="http://127.0.0.1:11434"):
    with urllib.request.urlopen(base + "/api/" + endpoint, timeout=5) as response:
        return json.load(response)


def publish(path, value):
    temporary = path.with_suffix(".tmp")
    temporary.write_text(
        json.dumps(value, ensure_ascii=False, indent=2), encoding="utf-8"
    )
    os.replace(temporary, path)


def command(args):
    result = subprocess.run(
        args,
        capture_output=True,
        text=True,
        encoding="utf-8",
        errors="replace",
        creationflags=FLAGS,
        timeout=20,
    )
    return {
        "exit_code": result.returncode,
        "stdout": result.stdout[-16000:],
        "stderr": result.stderr[-4000:],
    }


def translation_stage(prompt):
    return (
        "refine"
        if prompt.startswith("Translate the Japanese Source Text")
        else "translation"
    )


def child(arguments, *, prepare_engine=None):
    # Match production runner import order: bind isolated paths BEFORE engine import.
    from uav_downloader.core import paths

    data = Path(arguments[arguments.index("--data") + 1])
    from nassav.subtitles.runner import native_data_path

    isolated_data = native_data_path(data)
    paths.product_data_dir = lambda *a, **kw: isolated_data
    from uav_downloader.subtitles import engine

    if prepare_engine:
        prepare_engine(engine)
    from nassav.subtitles import pipeline, translation
    import requests

    timing, counts, events, native_evidence = {}, {}, [], []

    def instrument(owner, name):
        original = getattr(owner, name)

        @functools.wraps(original)
        def measured(*args, **kwargs):
            began = time.perf_counter()
            try:
                return original(*args, **kwargs)
            finally:
                timing[name] = timing.get(name, 0) + time.perf_counter() - began
                counts[name] = counts.get(name, 0) + 1
                if name == "_run_whisper_cli_batch" and len(args) >= 5:
                    log = Path(args[2]) / f"batch-{args[4]:05d}.log"
                    if log.is_file():
                        for line in log.read_text(
                            encoding="utf-8", errors="replace"
                        ).splitlines():
                            if any(
                                key in line
                                for key in (
                                    "loaded CPU backend",
                                    "CUDA",
                                    "ggml_cuda",
                                    "load time",
                                    "system_info",
                                    "using device",
                                    "use gpu",
                                )
                            ):
                                native_evidence.append(line)

        setattr(owner, name, measured)

    for name in (
        "_prepare_runtime",
        "_extract_audio",
        "_run_external_vad",
        "_run_recognition",
        "_run_whisper_cli_batch",
        "_parse_whisper_cli_payload",
        "_atomic_copy",
        "_atomic_write_text",
    ):
        instrument(engine, name)
    for name in ("segment", "validate"):
        instrument(pipeline.TimingPipeline, name)
    instrument(translation.OllamaTranslationProvider, "translate_one")
    original_request = translation.OllamaTranslationProvider.request

    def request(self, *args, **kwargs):
        index = counts.get("translation_requests", 0)
        prompt = args[0] if args else kwargs.get("prompt", "")
        kind = translation_stage(prompt)
        counts["translation_requests"] = index + 1
        began = time.perf_counter()
        try:
            return original_request(self, *args, **kwargs)
        finally:
            timing[kind] = timing.get(kind, 0) + time.perf_counter() - began

    translation.OllamaTranslationProvider.request = request
    post = requests.Session.post

    def measured_post(self, url, *args, **kwargs):
        response = post(self, url, *args, **kwargs)
        if url.endswith("/api/chat"):
            lines = response.iter_lines

            def measured_lines(*a, **kw):
                for line in lines(*a, **kw):
                    if line:
                        event = json.loads(line)
                        if event.get("done"):
                            events.append(
                                {
                                    key: event.get(key)
                                    for key in (
                                        "eval_count",
                                        "eval_duration",
                                        "prompt_eval_count",
                                        "prompt_eval_duration",
                                        "load_duration",
                                        "total_duration",
                                    )
                                }
                            )
                            if len(events) == 1:
                                events[-1]["allocation"] = api(
                                    "ps", url.rsplit("/api/", 1)[0]
                                )
                    yield line

            response.iter_lines = measured_lines
        return response

    requests.Session.post = measured_post
    destination = Path(arguments[arguments.index("--work") + 1]) / "measurements.json"
    sys.argv = [str(BACKEND / "nassav/subtitles/runner.py"), *arguments]
    began = time.perf_counter()
    try:
        runpy.run_path(sys.argv[0], run_name="__main__")
    finally:
        publish(
            destination,
            {
                "inclusive_seconds": timing,
                "counts": counts,
                "ollama_events": events,
                "native_backend_evidence": native_evidence,
                "total_seconds": time.perf_counter() - began,
                "notes": [
                    "Nested timings overlap; do not sum inclusive stages.",
                    "Alignment is native ASR timestamp parsing; no separate forced alignment provider.",
                ],
            },
        )


def system_sample():
    idle, kernel, user = (ctypes.c_ulonglong() for _ in range(3))
    ctypes.windll.kernel32.GetSystemTimes(
        ctypes.byref(idle), ctypes.byref(kernel), ctypes.byref(user)
    )

    class Memory(ctypes.Structure):
        _fields_ = [("length", ctypes.c_ulong), ("load", ctypes.c_ulong)] + [
            (name, ctypes.c_ulonglong)
            for name in (
                "total",
                "available",
                "page_total",
                "page_available",
                "virtual_total",
                "virtual_available",
                "extended",
            )
        ]

    memory = Memory()
    memory.length = ctypes.sizeof(memory)
    ctypes.windll.kernel32.GlobalMemoryStatusEx(ctypes.byref(memory))
    gpu = command(
        [
            "nvidia-smi",
            "--query-gpu=utilization.gpu,memory.used",
            "--format=csv,noheader,nounits",
        ]
    )
    return {
        "time": time.time(),
        "cpu_idle_ticks": idle.value,
        "cpu_total_ticks": kernel.value + user.value,
        "system_ram_used_bytes": memory.total - memory.available,
        "gpu": gpu,
        "shared_gpu_memory_bytes": None,
        "shared_gpu_memory_reason": "Not exposed by nvidia-smi under WDDM",
    }


def summarize(output):
    from benchmark_subtitles import cues

    report = {
        "runs": [],
        "limitations": [
            "CPU, RAM and GPU telemetry is system-wide, not process-attributed.",
            "Cold/warm labels describe run order; actual model residency is recorded, not forced.",
            "Inclusive nested stage durations must not be summed.",
            "No human reference: accuracy, omission and real audio sync are not scored.",
            "GPU shared memory and exact offloaded layer count are unavailable from this probe.",
        ],
    }
    for work in sorted(output.glob("*-*")):
        measurements = work / "measurements.json"
        if not measurements.is_file():
            continue
        data = json.loads(measurements.read_text(encoding="utf-8"))
        row = {"run": work.name, **data}
        receipt = work / "result.json"
        row["result"] = (
            json.loads(receipt.read_text(encoding="utf-8"))
            if receipt.is_file()
            else None
        )
        exit_file = work / "exit.json"
        row["exit"] = (
            json.loads(exit_file.read_text(encoding="utf-8"))
            if exit_file.is_file()
            else None
        )
        row["success"] = bool(
            row["exit"]
            and row["exit"].get("exit_code") == 0
            and row["result"] is not None
            and not row["result"].get("error")
        )
        telemetry = work / "telemetry.json"
        samples = (
            json.loads(telemetry.read_text(encoding="utf-8"))
            if telemetry.is_file()
            else []
        )
        cpu, gpu, vram = [], [], []
        for previous, sample in zip(samples, samples[1:]):
            delta = sample["cpu_total_ticks"] - previous["cpu_total_ticks"]
            if delta > 0:
                cpu.append(
                    100
                    * (
                        1
                        - (sample["cpu_idle_ticks"] - previous["cpu_idle_ticks"])
                        / delta
                    )
                )
        for sample in samples:
            try:
                utilization, memory = sample["gpu"]["stdout"].strip().split(",")
                gpu.append(float(utilization))
                vram.append(float(memory))
            except (ValueError, KeyError):
                pass

        def stats(values):
            return (
                {"mean": sum(values) / len(values), "peak": max(values)}
                if values
                else None
            )

        row["system_cpu_percent"] = stats(cpu)
        row["system_gpu_percent"] = stats(gpu)
        row["system_vram_mib"] = stats(vram)
        row["system_ram_peak_bytes"] = max(
            (s["system_ram_used_bytes"] for s in samples), default=None
        )
        events = data.get("ollama_events", [])
        generated = sum(e.get("eval_count") or 0 for e in events)
        eval_seconds = sum(e.get("eval_duration") or 0 for e in events) / 1e9
        row["translation_tokens_per_second"] = (
            generated / eval_seconds if eval_seconds else None
        )
        row["translation_load_seconds"] = (
            sum(e.get("load_duration") or 0 for e in events) / 1e9
        )
        row["translation_prompt_tokens"] = sum(
            e.get("prompt_eval_count") or 0 for e in events
        )
        row["cue_counts"] = {
            lang: len(cues((work / "sample.wav").with_suffix(f".{lang}.srt")))
            for lang in ("ja", "zh-TW")
        }
        row["cues_per_minute_processing"] = (
            row["cue_counts"]["zh-TW"] * 60 / data["total_seconds"]
        )
        report["runs"].append(row)
    publish(output / "summary.json", report)
    print(
        json.dumps(
            {
                "completed_runs": len(report["runs"]),
                "summary": str(output / "summary.json"),
            }
        )
    )


def measure_extraction(video, output, lengths):
    ffmpeg = Path(r"C:\Users\huang\AppData\Local\NASSAV\runtime\0.2.0\tools\ffmpeg.exe")
    folder = output / "extraction-audit"
    folder.mkdir(exist_ok=True)
    rows = []
    for seconds in lengths:
        target = folder / f"{seconds}.wav"
        began = time.perf_counter()
        subprocess.run(
            [
                str(ffmpeg),
                "-v",
                "error",
                "-ss",
                "60",
                "-i",
                str(video),
                "-t",
                str(seconds),
                "-vn",
                "-ar",
                "16000",
                "-ac",
                "1",
                "-y",
                str(target),
            ],
            check=True,
            creationflags=FLAGS,
        )
        elapsed = time.perf_counter() - began
        with wave.open(str(target)) as stream:
            duration = stream.getnframes() / stream.getframerate()
        expected = json.loads(
            (output / f"{seconds}-cold/manifest.json").read_text(encoding="utf-8")
        )
        checksum = hashlib.sha256(target.read_bytes()).hexdigest()
        if duration != seconds or checksum != expected["audio_sha256"]:
            raise ValueError(
                "Extraction audit does not match the fixed benchmark sample"
            )
        rows.append(
            {
                "seconds": seconds,
                "extract_seconds": elapsed,
                "audio_sha256": checksum,
                "actual_audio_seconds": duration,
            }
        )
    publish(output / "extraction-audit.json", rows)
    print(json.dumps(rows))


def measure_translation_startup(output):
    from benchmark_subtitles import cues
    from nassav.subtitles.translation import LARGE_MODEL, OllamaTranslationProvider

    sample = output / "60-cold/sample.ja.srt"
    texts = [cue["text"] for cue in cues(sample)]
    if not texts:
        raise ValueError("A completed Japanese baseline is required")
    began = time.monotonic()
    while any(
        model.get("name") == LARGE_MODEL for model in api("ps").get("models", [])
    ):
        if time.monotonic() - began > 130:
            publish(
                output / "translation-startup.json",
                {"state": "cold_unavailable_model_still_resident"},
            )
            return
        time.sleep(2)
    data = output / "translation-startup"
    data.mkdir(exist_ok=True)
    provider = OllamaTranslationProvider(
        data, context=True, model=LARGE_MODEL, refine=True
    )
    observations = []
    for label in ("cold", "hot"):
        before = api("ps")
        start = time.perf_counter()
        # Deliberately bypass SQLite so this measures model inference, not a cache hit.
        text = provider.translate_one(texts[0], texts[1:3], "zh-TW", lambda: False)
        elapsed = time.perf_counter() - start
        observations.append(
            {
                "label": label,
                "seconds": elapsed,
                "before": before,
                "after": api("ps"),
                "output_sha256": hashlib.sha256(text.encode()).hexdigest(),
            }
        )
    publish(
        output / "translation-startup.json",
        {
            "state": "complete",
            "observations": observations,
            "notes": "Same source, context, 7B model and full refinement; no forced unload or keep_alive changes.",
        },
    )
    print(json.dumps(observations))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--video", type=Path)
    parser.add_argument("--models", type=Path)
    parser.add_argument("--output", type=Path)
    parser.add_argument("--database", type=Path)
    parser.add_argument("--lengths", nargs="+", type=int, default=[60, 300, 1800])
    parser.add_argument("--child", nargs=argparse.REMAINDER)
    parser.add_argument("--summarize", type=Path)
    parser.add_argument("--extract-only", action="store_true")
    parser.add_argument("--translation-startup", action="store_true")
    parser.add_argument(
        "--asr-backend",
        choices=("cpu", "cuda", "auto"),
        default=os.environ.get("NASSAV_ASR_BACKEND", "cpu"),
    )
    parser.add_argument(
        "--cuda-runtime", default=os.environ.get("NASSAV_ASR_CUDA_RUNTIME", "")
    )
    args = parser.parse_args()
    if args.child is not None:
        return child(args.child)
    if args.summarize:
        return summarize(args.summarize)
    if args.translation_startup:
        if not args.output:
            parser.error("Translation startup probe requires --output")
        return measure_translation_startup(args.output)
    if args.extract_only:
        if not args.video or not args.video.is_file() or not args.output:
            parser.error("Extraction audit requires --video and --output")
        return measure_extraction(args.video, args.output, args.lengths)
    if not args.video or not args.video.is_file() or not args.models or not args.output:
        parser.error("Existing --video, --models and --output required")
    if not args.lengths or any(not 0 < seconds <= 1800 for seconds in args.lengths):
        parser.error("Sample lengths must be 1–1800 seconds")
    if args.output.exists() and any(args.output.glob("*-*/manifest.json")):
        parser.error(
            "Use a fresh report directory; previous writable caches would contaminate the baseline"
        )
    for relative in (
        "subtitle_tools/models/ggml-large-v3-q5_0.bin",
        "subtitle_tools/models/ggml-silero-v6.2.0.bin",
        "subtitle_tools/whisper/v1.9.1/Release/whisper-cli.exe",
    ):
        if not (args.models / relative).is_file():
            parser.error("Required installed native asset missing: " + relative)
    args.output.mkdir(parents=True, exist_ok=True)
    diagnostics = {
        "gpu": command(
            [
                "nvidia-smi",
                "--query-gpu=name,driver_version,compute_cap,memory.total",
                "--format=csv,noheader",
            ]
        ),
        "packages": {},
        "notes": [
            "Isolated benchmark; production settings and subtitles are preserved."
        ],
        "asr_backend": args.asr_backend,
        "cuda_runtime": args.cuda_runtime,
    }
    for package in (
        "uav-downloader",
        "torch",
        "onnxruntime",
        "onnxruntime-gpu",
        "ctranslate2",
        "sherpa-onnx",
        "requests",
    ):
        try:
            diagnostics["packages"][package] = importlib.metadata.version(package)
        except importlib.metadata.PackageNotFoundError:
            diagnostics["packages"][package] = None
    for endpoint in ("version", "ps", "tags"):
        try:
            diagnostics["ollama_" + endpoint] = api(endpoint)
        except (OSError, ValueError) as exc:
            diagnostics[endpoint + "_error"] = str(exc)
    native = args.models / "subtitle_tools/whisper/v1.9.1/Release"
    diagnostics["whisper_cuda_libraries"] = [p.name for p in native.glob("*cuda*")]
    diagnostics["whisper_help"] = command([str(native / "whisper-cli.exe"), "--help"])
    publish(args.output / "diagnostics.json", diagnostics)
    while args.database:
        with sqlite3.connect(
            args.database.as_uri() + "?mode=ro", uri=True
        ) as connection:
            active = connection.execute(
                "select count(*) from nassav_subtitlejob where state in ('running','queued','cancelling')"
            ).fetchone()[0]
        if not active:
            break
        publish(
            args.output / "status.json",
            {"state": "waiting_for_production_job", "time": time.time()},
        )
        time.sleep(10)
    ffmpeg = Path(r"C:\Users\huang\AppData\Local\NASSAV\runtime\0.2.0\tools\ffmpeg.exe")
    for seconds in args.lengths:
        for temperature in ("cold", "warm"):
            work = args.output / f"{seconds}-{temperature}"
            work.mkdir(exist_ok=True)
            data = work / "data"
            # Hardlink immutable, already-installed assets; all writable caches are isolated.
            for directory in ("models", "whisper"):
                source = args.models / "subtitle_tools" / directory
                for path in source.rglob("*"):
                    if path.is_file():
                        target = (
                            data
                            / "subtitle_tools"
                            / path.relative_to(args.models / "subtitle_tools")
                        )
                        target.parent.mkdir(parents=True, exist_ok=True)
                        if not target.exists():
                            os.link(path, target)
            clip = work / "sample.wav"
            subprocess.run(
                [
                    str(ffmpeg),
                    "-v",
                    "error",
                    "-ss",
                    "60",
                    "-i",
                    str(args.video),
                    "-t",
                    str(seconds),
                    "-vn",
                    "-ar",
                    "16000",
                    "-ac",
                    "1",
                    "-y",
                    str(clip),
                ],
                check=True,
                creationflags=FLAGS,
            )
            manifest = {
                "source": str(args.video),
                "start": 60,
                "seconds": seconds,
                "audio_sha256": hashlib.sha256(clip.read_bytes()).hexdigest(),
                "quality": "extreme",
                "translation": "hy-mt3-7b",
                "context": True,
                "refine": True,
                "rerecognize": True,
                "label": temperature,
                "cold_warm_note": "Observed residency; no forced unload or keep-alive changes. ASR native processes reload per batch.",
                "ollama_before": api("ps"),
                "asr_backend": args.asr_backend,
                "cuda_runtime": args.cuda_runtime,
            }
            publish(work / "manifest.json", manifest)
            cmd = [
                sys.executable,
                "-u",
                str(Path(__file__).resolve()),
                "--child",
                "--video",
                str(clip),
                "--work",
                str(work),
                "--data",
                str(data),
                "--mode",
                "zh",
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
            ]
            cmd += [
                "--asr-backend",
                args.asr_backend,
                "--cuda-runtime",
                args.cuda_runtime,
            ]
            publish(
                args.output / "status.json",
                {
                    "state": "benchmarking",
                    "sample_seconds": seconds,
                    "run": temperature,
                    "time": time.time(),
                },
            )
            with (work / "run.log").open("wb") as log:
                process = subprocess.Popen(
                    cmd, stdout=log, stderr=log, creationflags=FLAGS
                )
                samples = []
                while process.poll() is None:
                    samples.append(system_sample())
                    publish(work / "telemetry.json", samples)
                    time.sleep(2)
            publish(
                work / "exit.json",
                {"exit_code": process.returncode, "ollama_after": api("ps")},
            )
            print(seconds, temperature, "exit", process.returncode, flush=True)
            receipt = work / "result.json"
            failed_receipt = (
                json.loads(receipt.read_text(encoding="utf-8")).get("error")
                if receipt.is_file()
                else "Missing result receipt"
            )
            if process.returncode or failed_receipt:
                publish(
                    args.output / "status.json",
                    {
                        "state": "benchmark_failed",
                        "sample_seconds": seconds,
                        "run": temperature,
                    },
                )
                return 1
    publish(args.output / "status.json", {"state": "complete"})
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

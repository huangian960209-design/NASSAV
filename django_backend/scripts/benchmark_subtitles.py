"""Compare local subtitle configurations on the SAME bounded audio sample.

Usage: uv run python scripts/benchmark_subtitles.py --audio PATH --output REPORT.json
       [--runtime ABS_PYTHON] [--data MODEL_CACHE] [--reference JA.txt]
       [--seconds 60] [--start 0] [--qualities auto quality extreme]
       [--translations local hy-mt3 hy-mt3-7b] [--refine]
Input media is never modified. Reports contain subtitle text; keep them private.
"""

import argparse
import json
import os
import re
import subprocess
import sys
import tempfile
import time
from pathlib import Path

BACKEND = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(BACKEND))
from nassav.subtitles.metrics import character_error_rate


def cues(path):
    if not path.is_file():
        return []
    blocks = re.split(r"\n\s*\n", path.read_text(encoding="utf-8-sig").strip())
    result = []
    for block in blocks:
        lines = block.splitlines()
        if len(lines) >= 3 and " --> " in lines[1]:
            result.append(
                {"id": lines[0], "timing": lines[1], "text": "\n".join(lines[2:])}
            )
    return result


def peak_memory(pid):
    if os.name != "nt":
        return None
    import ctypes
    from ctypes import wintypes

    class Memory(ctypes.Structure):
        _fields_ = [("cb", wintypes.DWORD), ("faults", wintypes.DWORD)] + [
            (name, ctypes.c_size_t)
            for name in (
                "peak",
                "working",
                "peak_paged",
                "paged",
                "peak_nonpaged",
                "nonpaged",
                "pagefile",
                "peak_pagefile",
            )
        ]

    kernel = ctypes.windll.kernel32
    kernel.OpenProcess.restype = wintypes.HANDLE
    kernel.OpenProcess.argtypes = [wintypes.DWORD, wintypes.BOOL, wintypes.DWORD]
    kernel.CloseHandle.argtypes = [wintypes.HANDLE]
    handle = kernel.OpenProcess(0x410, False, pid)
    if not handle:
        return None
    try:
        counter = Memory()
        counter.cb = ctypes.sizeof(counter)
        function = ctypes.windll.psapi.GetProcessMemoryInfo
        function.argtypes = [wintypes.HANDLE, ctypes.c_void_p, wintypes.DWORD]
        return (
            counter.peak
            if function(handle, ctypes.byref(counter), counter.cb)
            else None
        )
    finally:
        kernel.CloseHandle(handle)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--audio", required=True, type=Path)
    parser.add_argument("--output", required=True, type=Path)
    parser.add_argument(
        "--runtime",
        type=Path,
        default=BACKEND
        / ".subtitle-venv"
        / ("Scripts/python.exe" if os.name == "nt" else "bin/python"),
    )
    parser.add_argument(
        "--data", type=Path, default=BACKEND / "resource/subtitle-engine"
    )
    parser.add_argument("--reference", type=Path)
    parser.add_argument("--seconds", type=float, default=60)
    parser.add_argument("--start", type=float, default=0)
    parser.add_argument(
        "--qualities",
        nargs="+",
        choices=("auto", "fast", "balanced", "quality", "extreme"),
        default=["auto"],
    )
    parser.add_argument(
        "--translations",
        nargs="+",
        choices=("local", "hy-mt3", "hy-mt3-7b"),
        default=["local", "hy-mt3"],
    )
    parser.add_argument("--refine", action="store_true")
    args = parser.parse_args()
    if (
        not args.audio.is_file()
        or not args.runtime.is_file()
        or not 0 < args.seconds <= 300
        or args.start < 0
    ):
        parser.error("Provide existing audio/runtime and a sample of 0–300 seconds")
    args.output.parent.mkdir(parents=True, exist_ok=True)
    ffmpeg = subprocess.check_output(
        [
            str(args.runtime),
            "-c",
            "from uav_downloader.sites.base import locate_ffmpeg;print(locate_ffmpeg())",
        ],
        text=True,
    ).strip()
    reference = (
        args.reference.read_text(encoding="utf-8-sig") if args.reference else None
    )
    report = {
        "sample_seconds": args.seconds,
        "sample_start": args.start,
        "results": [],
        "notes": [
            "Elapsed time includes model preparation and cache effects; Japanese is reused between translators.",
            "Peak memory measures the runner only, excluding native ASR children and Ollama.",
            "CER uses NFKC and removes whitespace; null means no/bounded-out reference.",
            "Translation semantics and omission correctness require reviewed ground truth; no automatic quality score is claimed.",
        ],
    }
    with tempfile.TemporaryDirectory(
        prefix="subtitle-benchmark-", dir=args.output.parent
    ) as folder:
        for quality in args.qualities:
            work = Path(folder) / quality
            work.mkdir()
            clip = work / "sample.wav"
            subprocess.run(
                [
                    ffmpeg,
                    "-v",
                    "error",
                    "-ss",
                    str(args.start),
                    "-i",
                    str(args.audio),
                    "-t",
                    str(args.seconds),
                    "-vn",
                    "-ar",
                    "16000",
                    "-ac",
                    "1",
                    str(clip),
                ],
                check=True,
            )
            for translation in args.translations:
                for language in ("en", "zh-TW"):
                    clip.with_suffix(f".{language}.srt").unlink(missing_ok=True)
                reused = clip.with_suffix(".ja.srt").is_file()
                command = [
                    str(args.runtime),
                    "-u",
                    str(BACKEND / "nassav/subtitles/runner.py"),
                    "--video",
                    str(clip),
                    "--work",
                    str(work),
                    "--data",
                    str(args.data),
                    "--mode",
                    "all",
                    "--quality",
                    quality,
                    "--translation",
                    translation,
                    "--refine",
                    "yes" if args.refine and translation != "local" else "no",
                ]
                began = time.monotonic()
                peak = None
                with (work / "run.log").open("wb") as log:
                    process = subprocess.Popen(command, stdout=log, stderr=log)
                    try:
                        while process.poll() is None:
                            current = peak_memory(process.pid)
                            if current is not None:
                                peak = max(peak or 0, current)
                            if time.monotonic() - began > 3600:
                                raise TimeoutError(
                                    "Benchmark configuration exceeded one hour"
                                )
                            time.sleep(0.2)
                    finally:
                        if process.poll() is None:
                            if os.name == "nt":
                                subprocess.run(
                                    ["taskkill", "/PID", str(process.pid), "/T", "/F"],
                                    stdout=subprocess.DEVNULL,
                                    check=False,
                                )
                            else:
                                process.kill()
                            process.wait()
                tracks = {
                    language: cues(clip.with_suffix(f".{language}.srt"))
                    for language in ("ja", "en", "zh-TW")
                }
                source = tracks["ja"]
                expected = [(item["id"], item["timing"]) for item in source]
                result = {
                    "quality": quality,
                    "translation": translation,
                    "refine": args.refine and translation != "local",
                    "success": process.returncode == 0,
                    "elapsed_seconds": round(time.monotonic() - began, 3),
                    "runner_peak_bytes": peak,
                    "recognition_reused": reused,
                    "cer": character_error_rate(
                        reference, "".join(item["text"] for item in source)
                    )
                    if reference is not None
                    else None,
                    "cue_counts": {
                        language: len(items) for language, items in tracks.items()
                    },
                    "timeline_intact": all(
                        [(item["id"], item["timing"]) for item in tracks[language]]
                        == expected
                        for language in ("en", "zh-TW")
                    ),
                    "tracks": tracks,
                }
                receipt = work / "result.json"
                result["no_speech"] = (
                    json.loads(receipt.read_text(encoding="utf-8")).get("no_speech")
                    if process.returncode == 0 and receipt.is_file()
                    else None
                )
                report["results"].append(result)
                if translation != "local":
                    try:
                        import requests
                        from nassav.subtitles.catalog import MODELS

                        with requests.Session() as session:
                            session.trust_env = False
                            response = session.get(
                                "http://127.0.0.1:11434/api/ps", timeout=3
                            )
                            response.raise_for_status()
                            allocation = next(
                                (
                                    item
                                    for item in response.json().get("models", [])
                                    if item.get("name") == MODELS[translation]["alias"]
                                ),
                                {},
                            )
                            result["ollama_model_bytes"] = allocation.get("size")
                            result["ollama_vram_bytes"] = allocation.get("size_vram")
                    except (requests.RequestException, ValueError, KeyError):
                        result["ollama_model_bytes"] = result["ollama_vram_bytes"] = (
                            None
                        )
                args.output.write_text(
                    json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8"
                )
                print(
                    quality,
                    translation,
                    result["success"],
                    result["elapsed_seconds"],
                    flush=True,
                )
    return 0 if all(item["success"] for item in report["results"]) else 1


if __name__ == "__main__":
    raise SystemExit(main())

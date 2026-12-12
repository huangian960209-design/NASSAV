"""Verify an official CUDA archive and smoke-test before optional installation.

Usage (isolated subtitle Python): scripts/setup_whisper_cuda.py
  --archive ABS_ZIP --data ABS_ENGINE_DATA --sample ABS_PCM_WAV
  --output ABS_NEW_DIAGNOSTIC_DIR [--install]
The PCM sample must be 1–300s. CPU assets and user subtitles are never changed.
"""

import argparse
import hashlib
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import time
import zipfile

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from nassav.subtitles.asr_backend import free_vram, gpu_lease
from nassav.subtitles.runner import native_data_path

ARCHIVE_SHA256 = "106a2030eff8998e4ef320fe72e263a78449e9040386ee27c41ea80b001b601b"
MODEL_SHA256 = "d75795ecff3f83b5faa89d1900604ad8c780abd5739fae406de19f23ecd98ad1"
SOURCE = "https://github.com/ggml-org/whisper.cpp/releases/download/v1.9.1/whisper-cublas-12.4.0-bin-x64.zip"


def sha256(path):
    with path.open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    for name in ("archive", "data", "sample", "output"):
        parser.add_argument("--" + name, type=Path, required=True)
    parser.add_argument("--install", action="store_true")
    args = parser.parse_args()
    args.output = args.output.resolve()
    if args.output.exists():
        parser.error("Use a new diagnostic output directory")
    if sha256(args.archive) != ARCHIVE_SHA256:
        parser.error("Official archive SHA-256 mismatch")
    model = args.data / "subtitle_tools/models/ggml-large-v3-q5_0.bin"
    if sha256(model) != MODEL_SHA256:
        parser.error("Existing large-v3 Q5_0 model SHA-256 mismatch")
    from uav_downloader.core import paths

    data_path = native_data_path(args.data)
    paths.product_data_dir = lambda *a, **kw: data_path
    from uav_downloader.subtitles import engine
    from nassav.subtitles.recognition import install_whisper_timing_compatibility

    _, duration = engine._validate_pcm16_wav(str(args.sample))
    if not 1 <= duration <= 300:
        parser.error("Smoke sample must be 1–300 seconds of PCM16 mono 16kHz audio")
    args.output.mkdir(parents=True)
    candidate = args.output / "Release"
    candidate.mkdir()
    with zipfile.ZipFile(args.archive) as archive:
        for entry in archive.infolist():
            parts = Path(entry.filename).parts
            if len(parts) != 2 or parts[0] != "Release":
                continue
            name = parts[1]
            if name != "whisper-cli.exe" and not name.lower().endswith(".dll"):
                continue
            with archive.open(entry) as source, (candidate / name).open("wb") as target:
                shutil.copyfileobj(source, target)
    shutil.copy2(args.sample, args.output / "island-00000.wav")
    command = engine._whisper_cli_batch_args(
        str(native_data_path(candidate) / "whisper-cli.exe"),
        str(native_data_path(model.parent) / model.name),
        ["island-00000.wav"],
    )
    command = [
        "-ojf" if value == "-oj" else value for value in command if value != "-np"
    ]
    lock_root = Path(
        os.environ.get("NASSAV_SUBTITLE_GPU_LOCK_DIR")
        or Path(tempfile.gettempdir()) / "nassav-subtitle-gpu"
    )
    began = time.monotonic()
    with gpu_lease(lock_root, lambda: False):
        while free_vram() < 3072:
            if time.monotonic() - began > 120:
                raise TimeoutError("Insufficient VRAM; no models were unloaded")
            time.sleep(1)
        waited = time.monotonic() - began
        with (args.output / "native.log").open("wb") as log:
            result = subprocess.run(
                command,
                cwd=native_data_path(args.output),
                stdout=log,
                stderr=log,
                timeout=600,
                check=False,
                creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
            )
    if result.returncode:
        raise RuntimeError("Native CUDA inference failed; see native.log")
    evidence = (args.output / "native.log").read_text(
        encoding="utf-8", errors="replace"
    )
    if "using CUDA0 backend" not in evidence:
        raise RuntimeError("Native runtime did not confirm actual CUDA execution")
    payload = json.loads(
        (args.output / "island-00000.wav.json").read_text(encoding="utf-8")
    )
    install_whisper_timing_compatibility(engine)
    cues = engine._parse_whisper_cli_payload(
        payload, engine.SpeechIsland(0, duration), duration
    )
    if not cues:
        raise ValueError("Use a known speech sample; no cues were validated")
    receipt = {
        "schema": 1,
        "validated": True,
        "version": "v1.9.1",
        "source": SOURCE,
        "archive_sha256": ARCHIVE_SHA256,
        "model_sha256": MODEL_SHA256,
        "files": {p.name: sha256(p) for p in sorted(candidate.iterdir())},
        "evidence": "using CUDA0 backend",
        "systeminfo": payload.get("systeminfo"),
        "sample_sha256": sha256(args.sample),
        "sample_seconds": duration,
        "cues": len(cues),
        "wait_seconds": waited,
        "total_seconds": time.monotonic() - began,
        "note": "Observed compatibility; does not imply native sm_120 cubins or accuracy.",
    }
    (candidate / "nassav-cuda.json").write_text(
        json.dumps(receipt, indent=2), encoding="utf-8"
    )
    if args.install:
        data_root = args.data.resolve()
        destination = (
            data_root / "subtitle_tools/whisper-cuda/v1.9.1/Release"
        ).resolve()
        if not destination.is_relative_to(data_root):
            raise ValueError("CUDA installation path escapes DataDir")
        if destination.exists():
            raise FileExistsError(
                "Existing CUDA assets preserved; select another DataDir"
            )
        destination.parent.mkdir(parents=True, exist_ok=True)
        staging = destination.with_name("Release.staging-" + str(os.getpid())).resolve()
        if not staging.is_relative_to(data_root):
            raise ValueError("CUDA staging path escapes DataDir")
        shutil.copytree(candidate, staging)
        staging.rename(destination)
    print(
        json.dumps(
            {
                "validated": True,
                "installed": args.install,
                "cues": len(cues),
                "report": str(args.output),
            },
            ensure_ascii=False,
        )
    )


if __name__ == "__main__":
    main()

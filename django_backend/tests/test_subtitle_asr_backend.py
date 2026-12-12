"""ASR device selection, visible fallback, cache separation and GPU ownership.

Run: uv run pytest tests/test_subtitle_asr_backend.py -q
No model downloads or GPU required.
"""

import hashlib
import json
import os
from pathlib import Path
import subprocess
import sys
import time
from types import SimpleNamespace

import pytest

from nassav.subtitles.asr_backend import ASRBackend, gpu_lease, verified_runtime


class NativeError(RuntimeError):
    pass


class Cancelled(NativeError):
    pass


class TimedOut(NativeError):
    pass


@pytest.fixture(autouse=True)
def isolated_gpu_ownership(tmp_path, monkeypatch):
    monkeypatch.setenv("NASSAV_SUBTITLE_GPU_LOCK_DIR", str(tmp_path / "gpu-owner"))


@pytest.fixture
def runtime(tmp_path):
    root = tmp_path / "cuda"
    root.mkdir()
    files = {}
    for name in ("whisper-cli.exe", "ggml-cuda.dll"):
        (root / name).write_bytes(name.encode())
        files[name] = hashlib.sha256(name.encode()).hexdigest()
    model = tmp_path / "model.bin"
    model.write_bytes(b"fixed-model")
    receipt = {
        "schema": 1,
        "validated": True,
        "files": files,
        "model_sha256": hashlib.sha256(model.read_bytes()).hexdigest(),
    }
    (root / "nassav-cuda.json").write_text(json.dumps(receipt))
    return root, model


def native(tmp_path, *, fail=None, gpu_evidence=True):
    calls = []
    engine = SimpleNamespace(
        SubtitleError=NativeError,
        SubtitleCancelled=Cancelled,
        SubtitleProcessTimeout=TimedOut,
        _whisper_cli_batch_args=lambda exe, *args: [
            exe,
            "-np",
            "-bs",
            "5",
            "-bo",
            "5",
            "-ojf",
        ],
        _check_cancel=lambda check: (
            (_ for _ in ()).throw(Cancelled()) if check and check() else None
        ),
    )

    def batch(exe, model, work, names, index, check, **kwargs):
        command = engine._whisper_cli_batch_args(exe)
        calls.append(command)
        if "cuda" in exe:
            if fail:
                raise fail
            (Path(work) / f"batch-{index:05d}.log").write_text(
                "using CUDA0 backend" if gpu_evidence else "CPU only"
            )
        return [{"transcription": []} for _ in names]

    engine._run_whisper_cli_batch = batch
    return engine, calls


def invoke(engine, model, tmp_path, cancelled=None):
    return engine._run_whisper_cli_batch(
        "cpu.exe", str(model), str(tmp_path), ["island-00000.wav"], 0, cancelled
    )


def test_cuda_preserves_quality_proves_device_and_releases_lease(runtime, tmp_path):
    root, model = runtime
    backend = ASRBackend(tmp_path, "cuda", str(root), memory=lambda: 4096)
    engine, calls = native(tmp_path)
    backend.install(engine)
    result = invoke(engine, model, tmp_path)
    assert result[0]["nassav_asr_runtime"]["device"] == "cuda"
    assert calls[0][1:] == ["-bs", "5", "-bo", "5", "-ojf"]
    assert backend.report()["events"][0]["process_released"]
    with gpu_lease(backend.lock_root, lambda: False, timeout=0):
        pass


@pytest.mark.parametrize("mode", ["auto", "cuda"])
def test_vram_shortage_never_unloads_and_obeys_mode(runtime, tmp_path, mode):
    root, model = runtime
    backend = ASRBackend(tmp_path, mode, str(root), memory=lambda: 1024, timeout=0)
    engine, calls = native(tmp_path)
    backend.install(engine)
    if mode == "cuda":
        with pytest.raises(NativeError, match="Insufficient free VRAM"):
            invoke(engine, model, tmp_path)
        assert not calls
    else:
        result = invoke(engine, model, tmp_path)
        assert result[0]["nassav_asr_runtime"]["device"] == "cpu"
        assert "Insufficient free VRAM" in backend.report()["fallback_reason"]
        assert calls[0][0] == "cpu.exe"
        assert "-ng" in calls[0]


@pytest.mark.parametrize("failure", [NativeError("GPU initialization failed"), None])
def test_auto_runtime_failure_or_silent_cpu_falls_back_once(runtime, tmp_path, failure):
    root, model = runtime
    backend = ASRBackend(tmp_path, "auto", str(root), memory=lambda: 4096)
    engine, calls = native(tmp_path, fail=failure, gpu_evidence=False)
    backend.install(engine)
    invoke(engine, model, tmp_path)
    invoke(engine, model, tmp_path)
    assert ["cuda" in row[0] for row in calls] == [True, False, False]
    assert backend.report()["fallback_reason"]


@pytest.mark.parametrize("failure", [Cancelled(), TimedOut()])
def test_cancel_and_timeout_never_restart_on_cpu(runtime, tmp_path, failure):
    root, model = runtime
    backend = ASRBackend(tmp_path, "auto", str(root), memory=lambda: 4096)
    engine, calls = native(tmp_path, fail=failure)
    backend.install(engine)
    with pytest.raises(type(failure)):
        invoke(engine, model, tmp_path)
    assert len(calls) == 1


def test_receipt_tamper_and_unverified_runtime_rejected(runtime, tmp_path):
    root, _ = runtime
    (root / "ggml-cuda.dll").write_bytes(b"changed")
    with pytest.raises(ValueError, match="checksum"):
        verified_runtime(root)
    assert ASRBackend(tmp_path, "auto", str(root)).cuda is None
    with pytest.raises(ValueError, match="unavailable"):
        ASRBackend(tmp_path, "cuda", str(root))


def test_changed_model_rejected_before_inference(runtime, tmp_path):
    root, model = runtime
    model.write_bytes(b"another-model")
    backend = ASRBackend(tmp_path, "cuda", str(root), memory=lambda: 4096)
    engine, calls = native(tmp_path)
    backend.install(engine)
    with pytest.raises(NativeError, match="Model differs"):
        invoke(engine, model, tmp_path)
    assert not calls


def test_fallback_report_does_not_disclose_private_paths(runtime, tmp_path):
    root, model = runtime
    backend = ASRBackend(tmp_path, "auto", str(root), memory=lambda: 4096)
    engine, _ = native(tmp_path, fail=NativeError("failed E:/private/video.mp4"))
    backend.install(engine)
    invoke(engine, model, tmp_path)
    assert "private/video" not in json.dumps(backend.report())
    diagnostic = next((tmp_path / "asr-errors").glob("*.json"))
    assert "private/video" in diagnostic.read_text(encoding="utf-8")


def test_translation_waits_for_same_gpu_lease_and_releases_after_error(tmp_path):
    backend = ASRBackend(tmp_path, "cpu")
    engine = SimpleNamespace(
        translate_cues=lambda: (_ for _ in ()).throw(ValueError("translation"))
    )
    backend.guard_translation(engine, lambda: False)
    with pytest.raises(ValueError, match="translation"):
        engine.translate_cues()
    with gpu_lease(backend.lock_root, lambda: False, timeout=0):
        pass
    assert backend.events[-1]["phase"] == "translation"


def test_gpu_lease_cancel_and_busy_are_bounded(tmp_path):
    with pytest.raises(InterruptedError):
        with gpu_lease(tmp_path, lambda: True):
            pytest.fail("cancelled lease was acquired")
    with gpu_lease(tmp_path, lambda: False):
        with pytest.raises(TimeoutError):
            with gpu_lease(tmp_path, lambda: False, timeout=0):
                pytest.fail("busy lease was acquired")


def test_different_data_directories_share_gpu_ownership(tmp_path):
    first = ASRBackend(tmp_path / "first", "cpu")
    second = ASRBackend(tmp_path / "second", "cpu")
    with gpu_lease(first.lock_root, lambda: False):
        with pytest.raises(TimeoutError):
            with gpu_lease(second.lock_root, lambda: False, timeout=0):
                pytest.fail("different DataDir bypassed resource ownership")


def test_forced_cuda_rejects_cached_cpu_fallback(runtime, tmp_path):
    root, _ = runtime
    backend = ASRBackend(tmp_path, "cuda", str(root))
    engine, _ = native(tmp_path)
    backend.install(engine)
    with pytest.raises(NativeError, match="cannot reuse"):
        engine._nassav_cached_asr({"nassav_asr_runtime": {"device": "cpu"}})
    assert not backend.events


def test_gpu_ownership_is_released_when_owner_process_is_killed(tmp_path):
    ready = tmp_path / "ready"
    code = """
from pathlib import Path
import sys, time
from nassav.subtitles.asr_backend import gpu_lease
with gpu_lease(sys.argv[1], lambda: False):
    Path(sys.argv[2]).write_text('ready')
    time.sleep(30)
"""
    env = dict(os.environ, PYTHONPATH=str(Path(__file__).resolve().parents[1]))
    process = subprocess.Popen(
        # Windows venv python.exe can be a redirector with a surviving child.
        [
            getattr(sys, "_base_executable", sys.executable),
            "-c",
            code,
            str(tmp_path),
            str(ready),
        ],
        env=env,
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
        creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
    )
    try:
        began = time.monotonic()
        while (
            not ready.exists()
            and time.monotonic() - began < 10
            and process.poll() is None
        ):
            time.sleep(0.05)
        assert ready.exists(), "child never acquired the GPU lease"
        process.terminate()
        process.wait(timeout=5)
        with gpu_lease(tmp_path, lambda: False, timeout=1):
            pass
    finally:
        if process.poll() is None:
            process.kill()
            process.wait(timeout=5)

"""Verified native ASR selection and cooperative, process-scoped GPU leases.

Never unload Ollama models: wait for their existing expiry or use explicit CPU
fallback. Native processes are synchronous and release VRAM before translation.
"""

import hashlib
import atexit
import json
import logging
import os
import re
import shutil
from contextlib import contextmanager, ExitStack
from pathlib import Path
import subprocess
import tempfile
import time
import traceback
import uuid
from abc import ABC, abstractmethod

LOG = logging.getLogger(__name__)
FLAGS = getattr(subprocess, "CREATE_NO_WINDOW", 0)


def public_reason(exc):
    """Native exceptions can contain private media/runtime paths."""
    message = str(exc)
    for prefix in (
        "Insufficient free VRAM",
        "Another subtitle process owns",
        "Model differs from",
        "Native runtime did not confirm",
        "CUDA runtime checksum mismatch",
        "CUDA receipt is incomplete",
        "CUDA runtime has no validated receipt",
        "Unsafe CUDA receipt path",
    ):
        if message.startswith(prefix):
            return message
    return "CUDA runtime unavailable or inference failed; see private engine log"


def free_vram():
    result = subprocess.run(
        [
            "nvidia-smi",
            "--id=0",
            "--query-gpu=memory.free",
            "--format=csv,noheader,nounits",
        ],
        capture_output=True,
        text=True,
        timeout=5,
        creationflags=FLAGS,
        check=True,
    )
    return int(result.stdout.strip())


def verified_runtime(directory):
    root = Path(directory).resolve()
    receipt = json.loads((root / "nassav-cuda.json").read_text(encoding="utf-8"))
    if (
        not isinstance(receipt, dict)
        or receipt.get("schema") != 1
        or receipt.get("validated") is not True
    ):
        raise ValueError("CUDA runtime has no validated receipt")
    files = receipt.get("files", {})
    if not isinstance(files, dict) or not {"whisper-cli.exe", "ggml-cuda.dll"}.issubset(
        files
    ):
        raise ValueError("CUDA receipt is incomplete")
    native_files = {
        p.name
        for p in root.iterdir()
        if p.suffix.lower() == ".dll" or p.name == "whisper-cli.exe"
    }
    if native_files != set(files):
        raise ValueError("CUDA receipt is incomplete")
    for name, digest in files.items():
        path = root / name
        if path.parent != root or path.resolve().parent != root:
            raise ValueError("Unsafe CUDA receipt path")
        with path.open("rb") as stream:
            actual = hashlib.file_digest(stream, "sha256").hexdigest()
        if actual != digest:
            raise ValueError("CUDA runtime checksum mismatch: " + name)
    return root / "whisper-cli.exe", receipt


@contextmanager
def gpu_lease(data, cancelled, *, timeout=120, clock=time.monotonic, sleep=time.sleep):
    """An OS lock is released on crashes; a stale file does not retain ownership."""
    path = Path(data) / "gpu-resource.lock"
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open("a+b") as handle:
        handle.seek(0, 2)
        if not handle.tell():
            handle.write(b"0")
            handle.flush()
        began = clock()
        while True:
            if cancelled():
                raise InterruptedError("GPU resource wait cancelled")
            handle.seek(0)
            try:
                if os.name == "nt":
                    import msvcrt

                    msvcrt.locking(handle.fileno(), msvcrt.LK_NBLCK, 1)
                else:
                    import fcntl

                    fcntl.flock(handle.fileno(), fcntl.LOCK_EX | fcntl.LOCK_NB)
                break
            except OSError:
                if clock() - began >= timeout:
                    raise TimeoutError("Another subtitle process owns the GPU lease")
                sleep(0.25)
        try:
            yield clock() - began
        finally:
            handle.seek(0)
            if os.name == "nt":
                import msvcrt

                msvcrt.locking(handle.fileno(), msvcrt.LK_UNLCK, 1)
            else:
                import fcntl

                fcntl.flock(handle.fileno(), fcntl.LOCK_UN)


class RecognitionBackend(ABC):
    @abstractmethod
    def install(self, engine):
        """Install native inference selection without changing model quality."""

    @abstractmethod
    def report(self) -> dict:
        """Return device evidence and explicit fallback reasons."""

    @abstractmethod
    def guard_translation(self, engine, cancelled, expected_calls=1):
        """Coordinate translation with native GPU inference ownership."""

    @abstractmethod
    def finish_translation(self):
        """Close the owned phase before publishing its final receipt."""


class ASRBackend(RecognitionBackend):
    def __init__(
        self,
        data,
        mode="auto",
        runtime="",
        *,
        memory=free_vram,
        timeout=120,
        lifecycle="dynamic",
    ):
        if lifecycle not in ("shared", "release", "dynamic"):
            raise ValueError("Model lifecycle must be shared, release or dynamic")
        self.lifecycle = lifecycle
        if mode not in ("auto", "cpu", "cuda"):
            raise ValueError("ASR backend must be auto, cpu or cuda")
        self.data, self.mode, self.memory, self.timeout = (
            Path(data),
            mode,
            memory,
            timeout,
        )
        self.cuda = None
        self.reason = ""
        self.events = []
        self.model_digest = None
        self.cache_identity = None
        self.cuda_asset_seconds = 0.0
        self.cuda_asset_checks = 0
        if mode != "cpu":
            asset_began = time.monotonic()
            self.cuda_asset_checks += 1
            try:
                self.cuda, receipt = verified_runtime(
                    runtime or self.data / "subtitle_tools/whisper-cuda/v1.9.1/Release"
                )
                self.model_digest = receipt["model_sha256"]
                self.cache_identity = receipt["files"]
            except (OSError, ValueError, KeyError) as exc:
                self.cuda = None
                self.reason = public_reason(exc)
                if mode == "cuda":
                    raise ValueError(
                        "Verified CUDA runtime unavailable: " + self.reason
                    ) from exc
                LOG.warning("ASR Auto selected CPU: %s", self.reason, exc_info=True)
            finally:
                self.cuda_asset_seconds += time.monotonic() - asset_began
        self.checked_models = set()
        # All local data directories cooperate, including isolated diagnostics.
        self.lock_root = Path(
            os.environ.get("NYXIA_SUBTITLE_GPU_LOCK_DIR")
            or os.environ.get("NASSAV_SUBTITLE_GPU_LOCK_DIR")
            or Path(tempfile.gettempdir()) / "nassav-subtitle-gpu"
        )

    def report(self):
        report: dict = {
            "requested": self.mode,
            "fallback_reason": self.reason
            if any(event.get("device") for event in self.events)
            else "",
            "events": self.events,
            "setup": {
                "cuda_asset_checks": self.cuda_asset_checks,
                "cuda_asset_seconds": round(self.cuda_asset_seconds, 6),
                "cuda_executable_sha256": (self.cache_identity or {}).get(
                    "whisper-cli.exe"
                ),
                "model_sha256": self.model_digest,
            },
        }
        performance = getattr(self, "performance", None)
        if performance:
            report["performance"] = performance.report()
        return report

    def _save_failure(self, exc, work_dir, index, attempted):
        """Retain full private diagnostics before CPU fallback overwrites native logs."""
        identifier = uuid.uuid4().hex
        try:
            directory = self.data / "asr-errors"
            directory.mkdir(parents=True, exist_ok=True)
            log = Path(work_dir) / f"batch-{index:05d}.log"
            if attempted and log.is_file():
                shutil.copyfile(log, directory / f"{identifier}.log")
            (directory / f"{identifier}.json").write_text(
                json.dumps(
                    {
                        "requested": self.mode,
                        "time": time.time(),
                        "native_attempted": attempted,
                        "traceback": "".join(traceback.format_exception(exc)),
                    },
                    ensure_ascii=False,
                ),
                encoding="utf-8",
            )
            return identifier
        except OSError:
            LOG.warning("Could not retain private ASR diagnostics", exc_info=True)
            return None

    def install(self, engine):
        original, arguments = (
            engine._run_whisper_cli_batch,
            engine._whisper_cli_batch_args,
        )
        executing_cuda = False
        engine._nassav_asr_identity = self.cache_identity
        engine._nassav_reuse_cpu_cache = self.mode == "auto"
        engine._nassav_checkpoint_events = self.events

        def native_receipt(command, log_path):
            if "-ng" in command:
                return {"device": "cpu", "reason": self.reason}
            if (
                self.cuda is not None
                and Path(command[0]).resolve() == self.cuda.resolve()
            ):
                try:
                    with Path(log_path).open("rb") as stream:
                        head = stream.read(16384)
                        if b"main: processing" in head:
                            engine._nassav_asr_decoding = True
                        if b"using CUDA0 backend" in head:
                            return {"device": "cuda"}
                except OSError:
                    pass
            return None

        engine._nassav_native_receipt = native_receipt

        def cached(payload):
            runtime = payload.get("nassav_asr_runtime", {"device": "cpu"})
            device = runtime.get("device") if isinstance(runtime, dict) else None
            if self.mode == "cuda" and device != "cuda":
                raise engine.SubtitleError(
                    "CUDA mode cannot reuse a CPU fallback checkpoint"
                )
            if (
                self.mode == "auto"
                and device == "cpu"
                and isinstance(runtime, dict)
                and runtime.get("reason")
            ):
                self.reason = public_reason(ValueError(str(runtime["reason"])))
            self.events.append(
                {
                    "phase": "checkpoint",
                    "device": device if device in ("cpu", "cuda") else "unknown",
                }
            )

        engine._nassav_cached_asr = cached

        def cpu(exe, model, work_dir, names, index, cancelled, **kwargs):
            result = original(exe, model, work_dir, names, index, cancelled, **kwargs)
            return [
                dict(
                    payload, nassav_asr_runtime={"device": "cpu", "reason": self.reason}
                )
                for payload in result
            ]

        def args(*values, **kwargs):
            command = arguments(*values, **kwargs)
            # Full startup diagnostics prove actual GPU buffers, not just DLL discovery.
            if executing_cuda:
                return [arg for arg in command if arg != "-np"]
            return command if "-ng" in command else command + ["-ng"]

        def batch(exe, model, work_dir, names, index, cancelled, **kwargs):
            nonlocal executing_cuda
            attempted = False
            began = None
            waited = 0.0
            callback = kwargs.get("progress_callback")
            engine._nassav_asr_decoding = self.cuda is None

            def check():
                return bool(cancelled and cancelled())

            if self.cuda is None:
                self.events.append({"device": "cpu", "reason": self.reason})
                return cpu(exe, model, work_dir, names, index, cancelled, **kwargs)
            try:
                model_path = Path(model)
                stat = model_path.stat()
                identity = (
                    str(model_path.resolve()),
                    stat.st_dev,
                    stat.st_ino,
                    stat.st_size,
                    stat.st_mtime_ns,
                    stat.st_ctime_ns,
                )
                if identity not in self.checked_models:
                    from .assets import install_asset_digests

                    digest = install_asset_digests(engine).digest(model_path, cancelled)
                    if digest != self.model_digest:
                        raise ValueError("Model differs from the CUDA validation model")
                    self.checked_models.add(identity)
                began = time.monotonic()
                if callback:
                    callback("waiting_gpu", None)
                with gpu_lease(
                    self.lock_root, check, timeout=self.timeout
                ) as lock_waited:
                    memory_began = time.monotonic()
                    available = self.memory()
                    while available < 3072:
                        engine._check_cancel(cancelled)
                        if time.monotonic() - began >= self.timeout:
                            raise TimeoutError(
                                "Insufficient free VRAM (requires 3072 MiB); existing models were not unloaded"
                            )
                        callback = kwargs.get("progress_callback")
                        if callback:
                            callback("waiting_gpu", None)
                        time.sleep(1)
                        available = self.memory()
                    memory_waited = time.monotonic() - memory_began
                    waited = time.monotonic() - began
                    executing_cuda = True
                    attempted = True
                    if callback:
                        callback("asr_loading", None)
                    native_began = time.monotonic()
                    try:
                        result = original(
                            str(self.cuda),
                            model,
                            work_dir,
                            names,
                            index,
                            cancelled,
                            **kwargs,
                        )
                    finally:
                        executing_cuda = False
                    native_seconds = time.monotonic() - native_began
                    if callback:
                        callback("asr_validation", None)
                    log_path = Path(work_dir) / f"batch-{index:05d}.log"
                    with log_path.open("rb") as stream:
                        evidence = stream.read(16384).decode("utf-8", errors="replace")
                        stream.seek(max(0, stream.seek(0, 2) - 16384))
                        timings = stream.read().decode("utf-8", errors="replace")
                    if "using CUDA0 backend" not in evidence:
                        raise ValueError(
                            "Native runtime did not confirm CUDA0 execution"
                        )
                    self.events.append(
                        {
                            "device": "cuda",
                            "wait_seconds": round(waited, 3),
                            "gpu_lock_wait_seconds": round(lock_waited, 6),
                            "vram_probe_wait_seconds": round(memory_waited, 6),
                            "vram_available_mib": available,
                            "evidence": "using CUDA0 backend",
                            "process_released": True,
                            "native_seconds": round(native_seconds, 3),
                            "reported_load_seconds": float(match.group(1)) / 1000
                            if (
                                match := re.search(
                                    r"load time\s*=\s*([\d.]+) ms", timings
                                )
                            )
                            else None,
                            "unload_seconds": None,
                        }
                    )
                    return [
                        dict(payload, nassav_asr_runtime={"device": "cuda"})
                        for payload in result
                    ]
            except (
                OSError,
                ValueError,
                TimeoutError,
                subprocess.SubprocessError,
                engine.SubtitleError,
            ) as exc:
                # Cancellation and timeouts must retain their task lifecycle semantics.
                if check() or isinstance(
                    exc,
                    (
                        engine.SubtitleCancelled,
                        engine.SubtitleProcessTimeout,
                        getattr(
                            engine, "SubtitleStorageError", engine.SubtitleCancelled
                        ),
                    ),
                ):
                    raise
                self.reason = public_reason(exc)
                diagnostic = self._save_failure(exc, work_dir, index, attempted)
                LOG.exception(
                    "CUDA ASR failed; requested backend=%s; diagnostic=%s",
                    self.mode,
                    diagnostic,
                )
                if self.mode == "cuda":
                    raise engine.SubtitleError(
                        "CUDA ASR failed: " + self.reason
                    ) from exc
                self.cuda = None  # One fallback per task; no repeated load/unload loop.
                self.events.append(
                    {
                        "device": "cpu",
                        "reason": self.reason,
                        "diagnostic_id": diagnostic,
                        "wait_seconds": round(
                            waited
                            if attempted
                            else time.monotonic() - began
                            if began is not None
                            else 0,
                            3,
                        ),
                    }
                )
                # A failed native process may leave output JSON: never count it as new progress.
                for name in names:
                    (Path(work_dir) / (name + ".json")).unlink(missing_ok=True)
                return cpu(exe, model, work_dir, names, index, cancelled, **kwargs)

        engine._whisper_cli_batch_args = args
        engine._run_whisper_cli_batch = batch

    def guard_translation(self, engine, cancelled, expected_calls=1):
        original = engine.translate_cues
        provider = getattr(engine, "_nassav_translation_provider", None)
        if self.lifecycle != "shared" and provider is not None:
            from .model_runtime import ScopedOllamaRuntime

            stack = None
            runtime = None
            remaining = max(1, expected_calls)
            original_endpoint = provider.endpoint

            def close():
                nonlocal stack, runtime
                if stack is not None:
                    current, stack = stack, None
                    try:
                        current.close()
                    finally:
                        runtime = None
                        provider.endpoint = original_endpoint

            atexit.register(close)
            self._translation_close = close

            def owned_translate(*args, **kwargs):
                nonlocal stack, runtime, remaining
                try:
                    if stack is None:
                        began = time.monotonic()
                        stack = ExitStack()
                        stack.enter_context(
                            gpu_lease(self.lock_root, cancelled, timeout=900)
                        )
                        self.events.append(
                            {
                                "phase": "translation",
                                "wait_seconds": round(time.monotonic() - began, 3),
                            }
                        )
                        runtime = ScopedOllamaRuntime(
                            self.lock_root / "ollama-runtime", self.events
                        )
                        stack.callback(runtime.close)
                        provider.endpoint = runtime.open(
                            provider.model, provider.identity, cancelled
                        )
                    assert runtime is not None
                    with runtime.request_scope():
                        result = original(*args, **kwargs)
                    remaining -= 1
                    if self.lifecycle == "release" or remaining <= 0:
                        close()
                    return result
                except BaseException:
                    close()
                    raise

            engine.translate_cues = owned_translate
            return

        def translate(*args, **kwargs):
            began = time.monotonic()
            with gpu_lease(self.lock_root, cancelled, timeout=900):
                self.events.append(
                    {
                        "phase": "translation",
                        "wait_seconds": round(time.monotonic() - began, 3),
                    }
                )
                return original(*args, **kwargs)

        engine.translate_cues = translate

    @contextmanager
    def ollama_session(self, model, identity, cancelled):
        """Hold ``gpu_lease`` and, unless ``shared``, a scoped private Ollama runtime."""
        began = time.monotonic()
        with gpu_lease(self.lock_root, cancelled, timeout=900):
            self.events.append(
                {
                    "phase": "entities",
                    "wait_seconds": round(time.monotonic() - began, 3),
                }
            )
            if self.lifecycle == "shared":
                yield None
                return
            from .model_runtime import ScopedOllamaRuntime

            runtime = ScopedOllamaRuntime(
                self.lock_root / "ollama-runtime", self.events
            )
            try:
                endpoint = runtime.open(model, identity, cancelled)
                with runtime.request_scope():
                    yield endpoint
            finally:
                runtime.close()

    def finish_translation(self):
        close = getattr(self, "_translation_close", None)
        if close:
            close()

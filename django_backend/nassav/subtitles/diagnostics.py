"""Low-overhead per-run ASR timings; nested inclusive times are never summed."""

from abc import ABC, abstractmethod
from collections import defaultdict
from contextlib import contextmanager
from functools import wraps
from pathlib import Path
import re
import time


class PerformanceReport(ABC):
    @abstractmethod
    def report(self):
        """Return bounded counts and inclusive/exclusive wall timings."""


class ASRPerformance(PerformanceReport):
    def __init__(self, clock=time.perf_counter):
        self.clock = clock
        self.stages = defaultdict(
            lambda: {"calls": 0, "inclusive_seconds": 0.0, "exclusive_seconds": 0.0}
        )
        self.stack = []
        self.counters = defaultdict(int)
        self.native = []
        self.assets = None
        self.started = time.perf_counter()
        self.transitions = []

    def progress(self, stage, percent, published):
        self.counters["runner_progress_write_attempts"] += 1
        if not published:
            self.counters["runner_progress_write_failures"] += 1
            return
        if len(self.transitions) < 128 and (
            not self.transitions or self.transitions[-1]["stage"] != stage
        ):
            self.transitions.append(
                {
                    "stage": str(stage)[:64],
                    "percent": percent,
                    "after_seconds": round(time.perf_counter() - self.started, 6),
                }
            )

    @contextmanager
    def measure(self, name):
        frame = [self.clock(), 0.0]
        self.stack.append(frame)
        try:
            yield
        finally:
            elapsed = self.clock() - frame[0]
            self.stack.pop()
            if self.stack:
                self.stack[-1][1] += elapsed
            stage = self.stages[name]
            stage["calls"] += 1
            stage["inclusive_seconds"] += elapsed
            stage["exclusive_seconds"] += elapsed - frame[1]

    def report(self):
        report: dict = {
            "version": 1,
            "stages": {
                name: {k: round(v, 6) for k, v in item.items()}
                for name, item in self.stages.items()
            },
            "counts": dict(self.counters),
            "native": list(self.native),
            "progress_transitions": list(self.transitions),
            "timing_note": "Exclusive subtracts instrumented descendants; native wall includes callbacks. Internal decode timing is reported separately.",
        }
        if self.assets:
            report["asset_digests"] = self.assets.report()
        return report


def install_asr_performance(engine, backend, progress=None):
    """Instrument only runner-local modules, without telemetry subprocesses or media text."""
    if getattr(engine, "_nassav_asr_performance", None):
        return engine._nassav_asr_performance
    recorder = ASRPerformance()
    recorder.assets = getattr(engine, "_nassav_asset_digests", None)
    engine._nassav_asr_performance = recorder
    backend.performance = recorder

    def instrument(owner, name, label=None):
        original = getattr(owner, name, None)
        if original is None:
            return

        @wraps(original)
        def measured(*args, **kwargs):
            if progress and name == "_prepare_runtime":
                progress("asr_assets", None)
            if progress and name == "_run_external_vad":
                progress("asr_vad", None)
                notify = progress
                kwargs["progress_callback"] = lambda *a: notify("asr_vad", None)
            with recorder.measure(label or name):
                return original(*args, **kwargs)

        setattr(owner, name, measured)

    for name in (
        "_prepare_runtime",
        "_extract_audio",
        "_run_external_vad",
        "_run_recognition",
        "_parse_whisper_cli_payload",
        "_atomic_write_text",
        "_validate_pcm16_wav",
    ):
        instrument(engine, name)
    from . import checkpoints, recognition_recovery

    read = checkpoints.read_json

    def checked_read(*args, **kwargs):
        with recorder.measure("checkpoint_read_and_writer_check"):
            return read(*args, **dict(kwargs, observer=recorder))

    checkpoints.read_json = checked_read
    recognition_recovery.read_json = checkpoints.read_json
    instrument(checkpoints, "checksum", "checkpoint_checksum")
    instrument(checkpoints.VerifiedWindowStore, "save", "checkpoint_publish")
    instrument(checkpoints.VerifiedWindowStore, "load", "checkpoint_load")

    original = engine._run_process

    def process(command, log_path, *args, **kwargs):
        callback = kwargs.get("heartbeat_callback")
        is_asr = Path(command[0]).name.lower() == "whisper-cli.exe"
        began = time.perf_counter()

        def heartbeat():
            recorder.counters["heartbeat_calls"] += 1
            if callback:
                with recorder.measure("heartbeat"):
                    callback()

        try:
            return original(
                command, log_path, *args, **dict(kwargs, heartbeat_callback=heartbeat)
            )
        finally:
            if is_asr:
                recorder.counters["native_processes"] += 1
                entry: dict = {
                    "wall_seconds": round(time.perf_counter() - began, 6),
                    "windows": command.count("-f"),
                    "retry": "-ml" in command,
                    "cuda_confirmed": False,
                }
                try:
                    with Path(log_path).open("rb") as stream:
                        head = stream.read(16384)
                        stream.seek(max(0, stream.seek(0, 2) - 4096))
                        tail = stream.read().decode("utf-8", errors="replace")
                    entry["cuda_confirmed"] = b"using CUDA0 backend" in head
                    entry["internal_ms"] = {
                        name: float(value)
                        for name, value in re.findall(
                            r"(load|sample|encode|decode|batchd|prompt|total) time\s*=\s*([\d.]+) ms",
                            tail,
                        )
                    }
                except OSError:
                    pass
                recorder.native.append(entry)

    engine._run_process = process
    return recorder

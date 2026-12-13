"""Replaceable process boundary; keep AI libraries out of API/worker imports."""

import json
import os
import subprocess
import sys
import tempfile
import time
from abc import ABC, abstractmethod
from functools import lru_cache
from pathlib import Path

from django.conf import settings


class SubtitleCancelled(Exception):
    pass


def failure_asr_report(work):
    """Retain the runner's bounded structured performance receipt on failures."""
    try:
        path = Path(work) / "asr-diagnostics.json"
        if path.stat().st_size > 2 * 1024 * 1024:
            return {}
        receipt = json.loads(path.read_text(encoding="utf-8"))
        if (
            isinstance(receipt, dict)
            and receipt.get("requested") in ("auto", "cpu", "cuda")
            and isinstance(receipt.get("events"), list)
            and isinstance(receipt.get("performance"), dict)
        ):
            return {
                "asr": {
                    key: receipt[key]
                    for key in ("requested", "fallback_reason", "events", "performance")
                    if key in receipt
                }
            }
    except (OSError, ValueError, TypeError):
        pass
    return {}


@lru_cache(maxsize=8)
def probe_runtime(executable, minute):
    del minute
    try:
        result = subprocess.run(
            [
                str(executable),
                "-u",
                str(Path(__file__).with_name("runner.py")),
                "--probe",
            ],
            capture_output=True,
            timeout=15,
            check=False,
            creationflags=subprocess.CREATE_NO_WINDOW if sys.platform == "win32" else 0,
        )
        return result.returncode == 0
    except (OSError, subprocess.TimeoutExpired):
        return False


def configuration():
    config = (getattr(settings, "CONFIG", {}) or {}).get("Subtitles", {}) or {}
    local_python = (
        Path(settings.BASE_DIR)
        / ".subtitle-venv"
        / ("Scripts/python.exe" if sys.platform == "win32" else "bin/python")
    )
    return {
        "python": os.environ.get("NYXIA_SUBTITLE_PYTHON")
        or os.environ.get("NASSAV_SUBTITLE_PYTHON")
        or config.get("Python")
        or (str(local_python) if local_python.is_file() else ""),
        "data": os.environ.get("NYXIA_SUBTITLE_DATA_DIR")
        or os.environ.get("NASSAV_SUBTITLE_DATA_DIR")
        or config.get("DataDir")
        or str(Path(settings.RESOURCE_DIR) / "subtitle-engine"),
        "asr_backend": os.environ.get("NYXIA_ASR_BACKEND")
        or os.environ.get("NASSAV_ASR_BACKEND")
        or config.get("ASRBackend")
        or "auto",
        "cuda_runtime": os.environ.get("NYXIA_ASR_CUDA_RUNTIME")
        or os.environ.get("NASSAV_ASR_CUDA_RUNTIME")
        or config.get("CudaRuntime")
        or "",
        "model_lifecycle": os.environ.get("NYXIA_SUBTITLE_MODEL_LIFECYCLE")
        or os.environ.get("NASSAV_SUBTITLE_MODEL_LIFECYCLE")
        or config.get("ModelLifecycle")
        or "dynamic",
    }


class SubtitleEngine(ABC):
    @abstractmethod
    def available(self) -> bool:
        """Whether the configured engine can be invoked."""

    @abstractmethod
    def generate(
        self, video: Path, mode: str, quality: str, progress, cancelled
    ) -> dict:
        """Run generation with heartbeat/progress and cooperative cancellation."""


class UAVEngine(SubtitleEngine):
    runner = Path(__file__).with_name("runner.py")

    def __init__(
        self,
        *,
        translation="local",
        context=True,
        refine=False,
        rerecognize=False,
        prepare_model=None,
        segmentation=None,
        operation="generate",
        languages=None,
    ):
        self.translation = translation
        self.context = context
        self.refine = refine
        self.rerecognize = rerecognize
        self.prepare_model = prepare_model
        self.segmentation = segmentation or {}
        self.operation = operation
        self.languages = languages or []

    def available(self) -> bool:
        executable = configuration()["python"]
        if (
            not executable
            or not Path(executable).is_absolute()
            or not Path(executable).is_file()
        ):
            return False
        return sys.platform == "win32" and probe_runtime(
            str(executable), int(time.monotonic() // 60)
        )

    def generate(self, video, mode, quality, progress, cancelled):
        config = configuration()
        if not config["python"]:
            raise RuntimeError(
                "請先設定 NYXIA_SUBTITLE_PYTHON / NASSAV_SUBTITLE_PYTHON 字幕引擎"
            )
        scratch = Path(getattr(settings, "SUBTITLE_WORK_DIR", video.parent))
        scratch.mkdir(parents=True, exist_ok=True)
        # Scratch files live on the video's volume, matching the upstream pipeline.
        with tempfile.TemporaryDirectory(
            prefix=".nassav-subtitle-", dir=scratch
        ) as folder:
            work = Path(folder)
            command = [
                str(config["python"]),
                "-u",
                str(self.runner),
                "--video",
                str(video),
                "--work",
                folder,
                "--data",
                str(config["data"]),
                "--mode",
                "ja" if self.prepare_model else mode,
                "--quality",
                quality,
                "--translation",
                self.translation,
                "--context",
                "yes" if self.context else "no",
                "--refine",
                "yes" if self.refine else "no",
                "--rerecognize",
                "yes" if self.rerecognize else "no",
                "--segmentation",
                json.dumps(self.segmentation),
                "--operation",
                self.operation,
                "--languages",
                json.dumps(self.languages),
                "--asr-backend",
                str(config["asr_backend"]),
                "--cuda-runtime",
                str(config["cuda_runtime"]),
                "--model-lifecycle",
                str(config["model_lifecycle"]),
            ]
            if self.prepare_model:
                command += ["--prepare-model", self.prepare_model]
            with (work / "engine.log").open("wb") as log:
                process = subprocess.Popen(
                    command,
                    stdout=log,
                    stderr=log,
                    creationflags=subprocess.CREATE_NO_WINDOW
                    if sys.platform == "win32"
                    else 0,
                    start_new_session=sys.platform != "win32",
                )
                started = time.monotonic()
                cancel_started = None
                try:
                    while process.poll() is None:
                        cancel = cancelled()
                        if cancel and cancel_started is None:
                            (work / "cancel").touch()
                            cancel_started = time.monotonic()
                        if (
                            cancel_started is not None
                            and time.monotonic() - cancel_started > 30
                        ):
                            raise SubtitleCancelled()
                        if time.monotonic() - started > 12 * 3600:
                            raise RuntimeError("字幕處理逾時，請重試")
                        try:
                            state = json.loads(
                                (work / "progress.json").read_text(encoding="utf-8")
                            )
                        except (OSError, ValueError):
                            state = {"stage": "starting", "progress": None}
                        progress(
                            state.get("stage", "processing"), state.get("progress")
                        )
                        time.sleep(1)
                    if cancel_started is not None or cancelled():
                        raise SubtitleCancelled()
                    if process.returncode:
                        # The private engine log may contain file paths. Do not return it via API.
                        import logging

                        with (work / "engine.log").open("rb") as failure_log:
                            failure_log.seek(max(0, failure_log.seek(0, 2) - 8192))
                            detail = failure_log.read().decode(
                                "utf-8", errors="replace"
                            )
                            logging.getLogger(__name__).error(
                                "Subtitle engine: %s",
                                detail,
                            )
                        if (
                            "Speech recognition runtime returned invalid timing"
                            in detail
                        ):
                            return {
                                "error": "語音辨識回傳無效時間戳，無法安全產生字幕。已保留通過驗證的片段快取，可重試此任務；持續失敗時請提供錯誤時間區間進行局部檢查。",
                                **failure_asr_report(work),
                            }
                        if (
                            "CUDA ASR failed:" in detail
                            or "Verified CUDA runtime unavailable:" in detail
                        ):
                            return {
                                "error": "CUDA 語音辨識失敗或缺少已驗證執行包，請檢查 GPU、可用顯存及引擎日誌；也可將 ASRBackend 設為 cpu 後重試。",
                                **failure_asr_report(work),
                            }
                        receipt = failure_asr_report(work)
                        if "TranslationRepeatLimitError:" in detail:
                            return {
                                "error": "本機翻譯模型重複輸出，單段補救仍未成功；已保留完成的翻譯階段，可重試此任務",
                                **receipt,
                            }
                        if receipt:
                            return {
                                "error": "本機字幕引擎失敗，請確認模型下載、磁碟空間與引擎安裝",
                                **receipt,
                            }
                        raise RuntimeError(
                            "本機字幕引擎失敗，請確認模型下載、磁碟空間與引擎安裝"
                        )
                    return json.loads(
                        (work / "result.json").read_text(encoding="utf-8")
                    )
                finally:
                    if process.poll() is None:
                        if sys.platform == "win32":
                            subprocess.run(
                                ["taskkill", "/PID", str(process.pid), "/T", "/F"],
                                stdout=subprocess.DEVNULL,
                                stderr=subprocess.DEVNULL,
                                creationflags=subprocess.CREATE_NO_WINDOW,
                                check=False,
                            )
                        else:
                            import signal

                            os.killpg(process.pid, signal.SIGTERM)
                        process.wait(timeout=15)

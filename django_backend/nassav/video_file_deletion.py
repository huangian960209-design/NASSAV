"""刪除本機影片檔：在 Windows 等環境下檔案仍被占用時重試。"""

from __future__ import annotations

import errno
import time
from pathlib import Path

from .video_stream_registry import suspend_video_streams


def _is_file_busy_error(exc: OSError) -> bool:
    if exc.errno in (errno.EBUSY, errno.EACCES, errno.EPERM):
        return True
    winerror = getattr(exc, "winerror", None)
    return winerror in (32, 33)


def unlink_video_file(
    path: Path | str,
    *,
    attempts: int = 12,
    initial_delay: float = 0.05,
) -> None:
    """
    刪除影片檔。若作業系統回報檔案使用中（如 Windows WinError 32），短暫等待後重試。
    """
    target = Path(path)
    if not target.exists():
        return

    delay = initial_delay
    last_error: OSError | None = None
    with suspend_video_streams(target):
        for attempt in range(attempts):
            try:
                target.unlink()
                return
            except FileNotFoundError:
                return
            except OSError as exc:
                last_error = exc
                if not _is_file_busy_error(exc) or attempt >= attempts - 1:
                    raise
                time.sleep(delay)
                delay = min(delay * 1.5, 0.5)

    if last_error is not None:
        raise last_error


def delete_avid_video_file(video_dir: Path | str, avid: str) -> int | None:
    """
    刪除 ``{VIDEO_DIR}/{AVID}.mp4``。

    Returns:
        刪除前檔案大小（bytes）；檔案不存在則回傳 None。
    """
    normalized = (avid or "").strip().upper()
    if not normalized:
        raise ValueError("avid is required")

    mp4_path = Path(video_dir) / f"{normalized}.mp4"
    if not mp4_path.is_file():
        return None

    file_size = mp4_path.stat().st_size
    unlink_video_file(mp4_path)
    return file_size

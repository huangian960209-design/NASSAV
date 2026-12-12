"""用 ffprobe 讀取本機影片的實際片長。"""

from __future__ import annotations

import subprocess
from pathlib import Path

_PROBE_TIMEOUT_SECONDS = 60


def probe_duration_seconds(path: Path | str) -> int | None:
    """回傳影片片長（秒）。檔案不存在或無法讀取時回傳 None。"""
    target = Path(path)
    if not target.is_file():
        return None
    try:
        proc = subprocess.run(
            [
                "ffprobe",
                "-v",
                "error",
                "-show_entries",
                "format=duration",
                "-of",
                "default=noprint_wrappers=1:nokey=1",
                str(target),
            ],
            capture_output=True,
            text=True,
            timeout=_PROBE_TIMEOUT_SECONDS,
            check=False,
        )
    except (OSError, subprocess.TimeoutExpired):
        return None
    if proc.returncode != 0:
        return None
    try:
        seconds = float((proc.stdout or "").strip())
    except ValueError:
        return None
    if seconds <= 0:
        return None
    rounded = int(round(seconds))
    return rounded if rounded > 0 else None

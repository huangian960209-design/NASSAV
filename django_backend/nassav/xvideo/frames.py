"""從 X 影片擷取第一幀，作為沒有封面時的預覽圖。"""

from __future__ import annotations

import os
import subprocess
from pathlib import Path

from loguru import logger

_ffmpeg_missing = False


def _discard(path: Path) -> None:
    if path.exists():
        path.unlink(missing_ok=True)


def capture_first_frame(source: Path, destination: Path) -> bool:
    """把影片第一幀寫成 JPEG。失敗時不留下半成品，並回傳 False。"""
    global _ffmpeg_missing
    if _ffmpeg_missing or not source.is_file():
        return False

    destination.parent.mkdir(parents=True, exist_ok=True)
    temporary = destination.with_name(f"{destination.stem}.part.jpg")
    _discard(temporary)
    try:
        result = subprocess.run(
            [
                "ffmpeg",
                "-hide_banner",
                "-loglevel",
                "error",
                "-nostdin",
                "-i",
                str(source),
                "-frames:v",
                "1",
                "-vf",
                "scale=1280:-2",
                "-q:v",
                "3",
                "-y",
                str(temporary),
            ],
            capture_output=True,
            text=True,
            check=False,
            timeout=60,
        )
    except FileNotFoundError:
        _ffmpeg_missing = True
        logger.warning("找不到 ffmpeg，略過 X 影片第一幀封面")
        _discard(temporary)
        return False
    except (subprocess.TimeoutExpired, OSError) as exc:
        logger.warning(f"擷取第一幀失敗 {source.name}: {exc}")
        _discard(temporary)
        return False

    if (
        result.returncode != 0
        or not temporary.is_file()
        or temporary.stat().st_size <= 0
    ):
        _discard(temporary)
        detail = (result.stderr or "").strip()
        if detail:
            logger.warning(f"擷取第一幀失敗 {source.name}: {detail}")
        return False

    os.replace(temporary, destination)
    return True

"""X 影片目錄與相對路徑解析。"""

from __future__ import annotations

from pathlib import Path

from django.conf import settings

VIDEO_EXTENSIONS = frozenset({".mp4", ".mkv", ".webm", ".mov"})
IMAGE_EXTENSIONS = (".jpg", ".jpeg", ".png", ".webp")
TEMP_SUFFIXES = (".part", ".tmp", ".crdownload", ".download", ".partial")


def xvideo_root() -> Path:
    path = Path(settings.XVIDEO_DIR)
    path.mkdir(parents=True, exist_ok=True)
    return path


def cover_root() -> Path:
    path = Path(settings.XVIDEO_COVER_DIR)
    path.mkdir(parents=True, exist_ok=True)
    return path


def meta_root() -> Path:
    """縮圖與推文 HTML 目錄，對應擴充功能的影片縮圖儲存資料夾。"""
    path = Path(settings.XVIDEO_META_DIR)
    path.mkdir(parents=True, exist_ok=True)
    return path


def avatar_root() -> Path:
    path = Path(settings.XVIDEO_AVATAR_DIR)
    path.mkdir(parents=True, exist_ok=True)
    return path


def is_relative_to(path: Path, root: Path) -> bool:
    try:
        path.resolve().relative_to(root.resolve())
    except (OSError, ValueError):
        return False
    return True


def resolve_under(root: Path, relative: str) -> Path:
    text = str(relative or "").replace("\\", "/").strip()
    if not text or text.startswith("/") or ".." in Path(text).parts:
        raise ValueError("路徑無效")
    root_resolved = root.resolve()
    candidate = (root_resolved / text).resolve()
    if not is_relative_to(candidate, root_resolved):
        raise ValueError("路徑無效")
    return candidate


def should_skip_video(path: Path) -> bool:
    name = path.name
    if not name or name.startswith("."):
        return True
    if any(part.startswith(".") for part in path.parts):
        return True
    lower = name.lower()
    if lower.endswith(TEMP_SUFFIXES):
        return True
    if path.suffix.lower() not in VIDEO_EXTENSIONS:
        return True
    try:
        if path.stat().st_size <= 0:
            return True
    except OSError:
        return True
    return False

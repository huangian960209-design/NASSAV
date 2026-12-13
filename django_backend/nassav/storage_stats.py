"""Aggregate on-disk resource usage for settings UI."""

from __future__ import annotations

from dataclasses import dataclass
from pathlib import Path

from django.conf import settings

from nassav.storage_paths import category_display_path


def bytes_to_gb(size_bytes: int) -> float:
    if size_bytes <= 0:
        return 0.0
    return round(size_bytes / (1024**3), 2)


def _file_path_prefix() -> str:
    try:
        prefix = (
            settings.CONFIG.get("FilePathPrefix", "")
            if hasattr(settings, "CONFIG")
            else ""
        )
    except Exception:
        prefix = ""
    return prefix or ""


def resolve_video_display_path(mp4_path: Path) -> str:
    """Match DownloadAbspathView: host mount path + optional config prefix."""
    try:
        abs_path = str(mp4_path.resolve())
    except OSError:
        abs_path = str(mp4_path.absolute())

    host_video_dir = getattr(settings, "VIDEO_HOST_DIR", None)
    if host_video_dir:
        base = str(host_video_dir).rstrip("/\\")
        abs_path = f"{base}/{mp4_path.name}"

    prefix = _file_path_prefix()
    return f"{prefix}{abs_path}"


def directory_usage(root: Path) -> tuple[int, int]:
    """Return (total_bytes, file_count) for all files under root."""
    if not root.is_dir():
        return 0, 0

    total_bytes = 0
    file_count = 0
    for entry in root.rglob("*"):
        if not entry.is_file():
            continue
        try:
            total_bytes += entry.stat().st_size
            file_count += 1
        except OSError:
            continue
    return total_bytes, file_count


@dataclass(frozen=True)
class StorageCategory:
    id: str
    label: str
    path: Path

    def to_dict(self) -> dict:
        size_bytes, file_count = directory_usage(self.path)
        display_path = category_display_path(self.id, self.path)
        return {
            "id": self.id,
            "label": self.label,
            "path": display_path,
            "file_count": file_count,
            "size_bytes": size_bytes,
            "size_gb": bytes_to_gb(size_bytes),
        }


def storage_categories() -> list[StorageCategory]:
    cover_root = Path(settings.COVER_DIR)
    thumb_root = Path(getattr(settings, "THUMBNAIL_DIR", cover_root / "thumbnails"))
    return [
        StorageCategory("video", "影片", Path(settings.VIDEO_DIR)),
        StorageCategory("xvideo", "X 影片", Path(settings.XVIDEO_DIR)),
        StorageCategory("cover", "封面", cover_root),
        StorageCategory("thumbnail", "縮圖", thumb_root),
        StorageCategory("avatar", "演員頭像", Path(settings.AVATAR_DIR)),
        StorageCategory(
            "recommendation_cover",
            "推薦封面",
            Path(settings.RECOMMENDATION_COVER_DIR),
        ),
    ]


def build_storage_overview() -> dict:
    categories = [item.to_dict() for item in storage_categories()]
    total_bytes = sum(item["size_bytes"] for item in categories)
    video_row = next((c for c in categories if c["id"] == "video"), None)
    video_bytes = video_row["size_bytes"] if video_row else 0
    xvideo_row = next((c for c in categories if c["id"] == "xvideo"), None)
    xvideo_bytes = xvideo_row["size_bytes"] if xvideo_row else 0
    other_bytes = max(0, total_bytes - video_bytes - xvideo_bytes)
    video_path = Path(settings.VIDEO_DIR)
    return {
        "resource_root": str(Path(settings.RESOURCE_DIR).resolve()),
        "video_dir": category_display_path("video", video_path),
        "categories": categories,
        "total_bytes": total_bytes,
        "total_gb": bytes_to_gb(total_bytes),
        "other_total_bytes": other_bytes,
        "other_total_gb": bytes_to_gb(other_bytes),
        "video_file_count": video_row["file_count"] if video_row else 0,
        "video_total_bytes": video_bytes,
        "video_total_gb": video_row["size_gb"] if video_row else 0.0,
        "xvideo_file_count": xvideo_row["file_count"] if xvideo_row else 0,
        "xvideo_total_bytes": xvideo_bytes,
        "xvideo_total_gb": bytes_to_gb(xvideo_bytes),
    }


def list_video_files(
    *,
    page: int = 1,
    page_size: int = 50,
    sort: str = "size_desc",
) -> dict:
    video_dir = Path(settings.VIDEO_DIR)
    if not video_dir.is_dir():
        return {
            "items": [],
            "total": 0,
            "page": page,
            "page_size": page_size,
            "pages": 1,
        }

    entries: list[tuple[str, int, Path]] = []
    for mp4 in video_dir.glob("*.mp4"):
        if not mp4.is_file():
            continue
        try:
            size_bytes = mp4.stat().st_size
        except OSError:
            continue
        avid = mp4.stem.upper()
        entries.append((avid, size_bytes, mp4))

    if sort == "name_asc":
        entries.sort(key=lambda row: row[0])
    else:
        entries.sort(key=lambda row: (-row[1], row[0]))

    total = len(entries)
    pages = max(1, (total + page_size - 1) // page_size)
    page = min(max(1, page), pages)
    start = (page - 1) * page_size
    slice_rows = entries[start : start + page_size]

    items = [
        {
            "avid": avid,
            "filename": mp4.name,
            "path": resolve_video_display_path(mp4),
            "size_bytes": size_bytes,
            "size_gb": bytes_to_gb(size_bytes),
        }
        for avid, size_bytes, mp4 in slice_rows
    ]

    return {
        "items": items,
        "total": total,
        "page": page,
        "page_size": page_size,
        "pages": pages,
    }

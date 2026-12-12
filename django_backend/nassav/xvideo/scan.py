"""掃描擴充功能下載的 X 影片，並用推文 HTML 補上創作者、內文與縮圖。"""

from __future__ import annotations

import shutil
from pathlib import Path

from django.db import transaction
from django.utils import timezone

from nassav.media_probe import probe_duration_seconds
from nassav.models import XCreator, XVideo

from .paths import (
    IMAGE_EXTENSIONS,
    VIDEO_EXTENSIONS,
    cover_root,
    meta_root,
    should_skip_video,
    xvideo_root,
)
from .sidecar import (
    TweetSidecar,
    filename_identity,
    parse_tweet_html,
    render_tweet_html,
)

_CONTENT_LIMIT = 8000


def _apply_file_stat(video: XVideo, path: Path, *, probe: bool) -> None:
    try:
        stat = path.stat()
    except OSError:
        video.file_exists = False
        return
    size_changed = video.file_size != stat.st_size
    video.file_size = stat.st_size
    video.file_exists = True
    if probe and (size_changed or video.duration is None):
        video.duration = probe_duration_seconds(path)


def _thumbnail_relative(meta: Path, relative: str) -> str:
    base = Path(relative).with_suffix("")
    for ext in IMAGE_EXTENSIONS:
        candidate = base.with_suffix(ext).as_posix()
        if (meta / candidate).is_file():
            return candidate
    return ""


def _remove_frame_file(video: XVideo, kept: Path | None = None) -> None:
    if (
        video.cover_source != "frame"
        or not video.cover_filename
        or video.cover_customized
    ):
        return
    try:
        source = (cover_root() / video.cover_filename).resolve()
        source.relative_to(cover_root().resolve())
    except (OSError, ValueError):
        return
    if kept is not None and source == kept.resolve():
        return
    if source.is_file():
        try:
            source.unlink()
        except OSError:
            pass


def _relocate_frame_cover(video: XVideo, meta: Path, relative: str) -> str:
    existing = _thumbnail_relative(meta, relative)
    if existing:
        _remove_frame_file(video, meta / existing)
        return existing
    if (
        video.cover_customized
        or video.cover_source != "frame"
        or not video.cover_filename
    ):
        return ""
    try:
        source = (cover_root() / video.cover_filename).resolve()
        source.relative_to(cover_root().resolve())
    except (OSError, ValueError):
        return ""
    if not source.is_file():
        return ""
    suffix = (
        source.suffix.lower() if source.suffix.lower() in IMAGE_EXTENSIONS else ".jpg"
    )
    destination_rel = Path(relative).with_suffix(suffix).as_posix()
    destination = meta / destination_rel
    destination.parent.mkdir(parents=True, exist_ok=True)
    if source != destination.resolve():
        shutil.copy2(source, destination)
        _remove_frame_file(video, destination)
    return destination_rel


def _write_missing_html(
    video: XVideo | None, meta: Path, relative: str, thumbnail: str
) -> bool:
    creators = []
    content = ""
    if video is not None:
        creators = [item.name for item in video.creators.all()]
        content = video.title or ""
    html_path = meta / Path(relative).with_suffix(".html")
    if html_path.is_file():
        if (
            video is not None
            and video.cover_source == "frame"
            and not video.cover_customized
        ):
            video.title_customized = False
            if len(creators) <= 1:
                video.creators_customized = False
        return False
    account, tweet_id = filename_identity(relative)
    if not content and not creators and not account and not thumbnail:
        return False
    sidecar = TweetSidecar(
        video_relative=relative,
        display_name=creators[0] if creators else account,
        screen_name=account,
        content=content,
        thumbnail_name=Path(thumbnail).name if thumbnail else "",
        tweet_id=tweet_id,
    )
    html_path.parent.mkdir(parents=True, exist_ok=True)
    html_path.write_text(render_tweet_html(sidecar), encoding="utf-8")
    if video is None:
        return True
    video.title_customized = False
    if len(creators) <= 1:
        video.creators_customized = False
    return True


def _load_sidecars(
    meta: Path, videos: dict[str, Path]
) -> dict[str, tuple[TweetSidecar, str]]:
    by_name: dict[str, list[str]] = {}
    for relative in videos:
        by_name.setdefault(Path(relative).name, []).append(relative)
    found: dict[str, tuple[TweetSidecar, str]] = {}
    if not meta.is_dir():
        return found
    for path in meta.rglob("*.html"):
        if not path.is_file() or path.name.startswith("."):
            continue
        try:
            parsed = parse_tweet_html(path.read_text(encoding="utf-8"))
        except OSError:
            continue
        if parsed is None:
            continue
        relative = parsed.video_relative
        if relative not in videos:
            matches = by_name.get(Path(relative).name, [])
            if len(matches) != 1:
                continue
            relative = matches[0]
            parsed.video_relative = relative
        thumbnail = ""
        if parsed.thumbnail_name:
            candidate = path.parent / parsed.thumbnail_name
            try:
                candidate.resolve().relative_to(meta.resolve())
            except (OSError, ValueError):
                candidate = None
            if candidate is not None and candidate.is_file():
                thumbnail = candidate.resolve().relative_to(meta.resolve()).as_posix()
        current = found.get(relative)
        if current and current[1] and not thumbnail:
            continue
        found[relative] = (parsed, thumbnail)
    return found


def _apply_sidecar(video: XVideo, sidecar: TweetSidecar, thumbnail: str) -> None:
    if not video.title_customized:
        video.title = sidecar.content[:_CONTENT_LIMIT]
    if not video.creators_customized and sidecar.creator_name:
        creator, _ = XCreator.objects.get_or_create(name=sidecar.creator_name)
        video.creators.set([creator])
    if video.cover_customized or not thumbnail:
        return
    video.cover_filename = thumbnail
    video.cover_source = "thumbnail"


def scan_xvideo_library(root: Path | None = None, meta: Path | None = None) -> dict:
    library = (root or xvideo_root()).resolve()
    library.mkdir(parents=True, exist_ok=True)
    metadata = (meta or meta_root()).resolve()
    metadata.mkdir(parents=True, exist_ok=True)

    found: dict[str, Path] = {}
    skipped = 0
    for path in library.rglob("*"):
        if not path.is_file():
            continue
        suffix = path.suffix.lower()
        temp_name = path.name.lower().endswith(
            (".part", ".tmp", ".crdownload", ".download", ".partial")
        )
        if suffix not in VIDEO_EXTENSIONS and not temp_name:
            continue
        if should_skip_video(path):
            skipped += 1
            continue
        try:
            relative = path.resolve().relative_to(library).as_posix()
        except ValueError:
            skipped += 1
            continue
        if ".." in Path(relative).parts:
            skipped += 1
            continue
        found[relative] = path

    existing = {
        item.relative_path: item for item in XVideo.objects.prefetch_related("creators")
    }
    for relative, video in existing.items():
        if relative not in found:
            continue
        thumbnail = _relocate_frame_cover(video, metadata, relative)
        _write_missing_html(video, metadata, relative, thumbnail)
    for relative in found:
        if relative in existing:
            continue
        thumbnail = _thumbnail_relative(metadata, relative)
        _write_missing_html(None, metadata, relative, thumbnail)

    sidecars = _load_sidecars(metadata, found)
    created = updated = missing = 0
    now = timezone.now()

    with transaction.atomic():
        for relative, path in found.items():
            video = existing.get(relative)
            sidecar = sidecars.get(relative)
            if video is None:
                video = XVideo(relative_path=relative, title="", scanned_at=now)
                _apply_file_stat(video, path, probe=True)
                video.save()
                if sidecar:
                    _apply_sidecar(video, sidecar[0], sidecar[1])
                    video.save()
                created += 1
                continue

            _apply_file_stat(video, path, probe=True)
            if sidecar:
                _apply_sidecar(video, sidecar[0], sidecar[1])
            video.scanned_at = now
            video.save()
            updated += 1

        for relative, video in existing.items():
            if relative in found or not video.file_exists:
                continue
            video.file_exists = False
            video.scanned_at = now
            video.save(update_fields=["file_exists", "scanned_at", "updated_at"])
            missing += 1

    return {
        "created": created,
        "updated": updated,
        "missing": missing,
        "skipped": skipped,
        "directory": str(library),
        "meta_directory": str(metadata),
    }

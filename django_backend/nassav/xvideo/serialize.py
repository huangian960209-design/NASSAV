"""X 影片 API 的查詢與序列化。"""

from __future__ import annotations

from django.core.paginator import Paginator
from django.db.models import Count, Q

from nassav.models import XCreator, XTag, XVideo

from .paths import avatar_root, cover_root, meta_root, resolve_under, xvideo_root
from .sidecar import clean_tweet_content


def _timestamp(value) -> int | None:
    if value is None:
        return None
    return int(value.timestamp())


def creator_dict(creator: XCreator, *, video_count: int | None = None) -> dict:
    count = video_count
    if count is None:
        count = getattr(creator, "video_count", None)
    if count is None:
        count = creator.videos.count()
    return {
        "id": creator.id,
        "name": creator.name,
        "has_avatar": bool(creator.avatar_filename),
        "video_count": int(count or 0),
    }


def tag_dict(tag: XTag, *, video_count: int | None = None) -> dict:
    count = video_count
    if count is None:
        count = getattr(tag, "video_count", None)
    if count is None:
        count = tag.videos.count()
    return {
        "id": tag.id,
        "name": tag.name,
        "video_count": int(count or 0),
    }


def video_dict(video: XVideo, *, detail: bool = False) -> dict:
    creators = [creator_dict(item, video_count=0) for item in video.creators.all()]
    for item in creators:
        item.pop("video_count", None)
    tags = [{"id": tag.id, "name": tag.name} for tag in video.tags.all()]
    payload = {
        "id": video.id,
        "title": clean_tweet_content(video.title or ""),
        "title_customized": bool(video.title_customized),
        "relative_path": video.relative_path,
        "duration": video.duration,
        "file_size": video.file_size,
        "file_exists": bool(video.file_exists),
        "has_cover": bool(video.cover_filename),
        "cover_url": f"/nassav/api/xvideos/{video.id}/cover"
        if video.cover_filename
        else "",
        "stream_url": f"/nassav/api/xvideos/{video.id}/stream",
        "creators": creators,
        "tags": tags,
        "watched": bool(video.watched),
        "is_favorite": bool(video.is_favorite),
        "rating": int(video.rating or 0),
        "playback_position_seconds": int(video.playback_position_seconds or 0),
        "watch_count": int(video.watch_count or 0),
        "last_watched_at": _timestamp(video.last_watched_at),
    }
    if detail:
        payload["user_note"] = video.user_note or ""
        payload["creators_customized"] = bool(video.creators_customized)
        payload["cover_customized"] = bool(video.cover_customized)
    return payload


def paginate(qs, page: int, page_size: int):
    paginator = Paginator(qs, page_size)
    current = min(max(page, 1), paginator.num_pages or 1)
    page_obj = paginator.get_page(current)
    pagination = {
        "total": paginator.count,
        "page": page_obj.number,
        "page_size": page_size,
        "pages": paginator.num_pages,
    }
    return page_obj, pagination


def _positive_int(value, default: int, limit: int) -> int:
    try:
        number = int(value)
    except (TypeError, ValueError):
        return default
    if number < 1:
        return default
    return min(number, limit)


def list_videos(params) -> tuple[list[dict], dict]:
    qs = XVideo.objects.prefetch_related("creators", "tags").all()
    keyword = str(params.get("q") or params.get("search") or "").strip()
    if keyword:
        qs = qs.filter(
            Q(title__icontains=keyword) | Q(relative_path__icontains=keyword)
        )
    creator = str(params.get("creator") or "").strip()
    if creator:
        if creator.isdigit():
            qs = qs.filter(creators__id=int(creator))
        else:
            qs = qs.filter(creators__name=creator)
    tag = str(params.get("tag") or "").strip()
    if tag:
        if tag.isdigit():
            qs = qs.filter(tags__id=int(tag))
        else:
            qs = qs.filter(tags__name=tag)
    favorite = str(params.get("favorite") or "").strip().lower()
    if favorite in {"1", "true", "yes"}:
        qs = qs.filter(is_favorite=True)
    qs = qs.distinct().order_by("-created_at", "-id")
    page = _positive_int(params.get("page"), 1, 100000)
    page_size = _positive_int(params.get("page_size"), 24, 100)
    page_obj, pagination = paginate(qs, page, page_size)
    return [video_dict(item) for item in page_obj.object_list], pagination


def list_creators(params) -> tuple[list[dict], dict]:
    qs = XCreator.objects.annotate(video_count=Count("videos", distinct=True))
    keyword = str(params.get("q") or params.get("search") or "").strip()
    if keyword:
        qs = qs.filter(name__icontains=keyword)
    qs = qs.order_by("-video_count", "name")
    page = _positive_int(params.get("page"), 1, 100000)
    page_size = _positive_int(params.get("page_size"), 24, 100)
    page_obj, pagination = paginate(qs, page, page_size)
    data = [
        creator_dict(item, video_count=getattr(item, "video_count", 0))
        for item in page_obj.object_list
    ]
    return data, pagination


def list_tags(params) -> tuple[list[dict], dict]:
    qs = XTag.objects.annotate(video_count=Count("videos", distinct=True))
    keyword = str(params.get("q") or params.get("search") or "").strip()
    if keyword:
        qs = qs.filter(name__icontains=keyword)
    qs = qs.order_by("-video_count", "name")
    page = _positive_int(params.get("page"), 1, 100000)
    page_size = _positive_int(params.get("page_size"), 24, 100)
    page_obj, pagination = paginate(qs, page, page_size)
    data = [
        tag_dict(item, video_count=getattr(item, "video_count", 0))
        for item in page_obj.object_list
    ]
    return data, pagination


def video_file(video: XVideo):
    return resolve_under(xvideo_root(), video.relative_path)


def cover_file(video: XVideo):
    if not video.cover_filename:
        return None
    if video.cover_source == "thumbnail":
        return resolve_under(meta_root(), video.cover_filename)
    if video.cover_source in {"upload", "frame"}:
        return resolve_under(cover_root(), video.cover_filename)
    return resolve_under(xvideo_root(), video.cover_filename)


def avatar_file(creator: XCreator):
    if not creator.avatar_filename:
        return None
    return resolve_under(avatar_root(), creator.avatar_filename)

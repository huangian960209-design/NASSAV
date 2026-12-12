"""User-defined resource collections (playlists), separate from scraped genres."""

from __future__ import annotations

import re
from typing import cast

from django.db import transaction
from django.db.models import Count, Max
from django.utils import timezone

from nassav.models import AVResource, ResourceCollection, ResourceCollectionItem, XVideo

_X_AVID = re.compile(r"^x:(\d+)$", re.IGNORECASE)


class ResourceCollectionError(Exception):
    pass


class ResourceCollectionNotFoundError(ResourceCollectionError):
    pass


class ResourceCollectionConflictError(ResourceCollectionError):
    pass


def serialize_collection_row(
    collection: ResourceCollection, *, item_count: int | None = None
) -> dict:
    count = item_count
    if count is None:
        count = getattr(collection, "item_count", None)
    if count is None:
        count = collection.items.count()
    return {
        "id": collection.id,
        "name": collection.name,
        "description": collection.description or "",
        "sort_order": collection.sort_order,
        "item_count": int(count or 0),
        "created_at": collection.created_at.isoformat()
        if collection.created_at
        else None,
        "updated_at": collection.updated_at.isoformat()
        if collection.updated_at
        else None,
    }


def list_collections() -> list[dict]:
    rows = (
        ResourceCollection.objects.annotate(item_count=Count("items"))
        .order_by("sort_order", "name")
        .all()
    )
    return [
        serialize_collection_row(row, item_count=getattr(row, "item_count", 0))
        for row in rows
    ]


def create_collection(*, name: str, description: str = "") -> dict:
    normalized = str(name or "").strip()
    if not normalized:
        raise ResourceCollectionError("清單名稱不可為空")
    if len(normalized) > 120:
        raise ResourceCollectionError("清單名稱過長")
    if ResourceCollection.objects.filter(name=normalized).exists():
        raise ResourceCollectionConflictError(f"清單「{normalized}」已存在")
    collection = ResourceCollection.objects.create(
        name=normalized,
        description=str(description or "").strip(),
    )
    return serialize_collection_row(collection, item_count=0)


def get_collection(collection_id: int) -> ResourceCollection:
    try:
        return ResourceCollection.objects.get(pk=collection_id)
    except ResourceCollection.DoesNotExist as exc:
        raise ResourceCollectionNotFoundError("收藏清單不存在") from exc


def update_collection(
    collection_id: int,
    *,
    name: str | None = None,
    description: str | None = None,
    sort_order: int | None = None,
) -> dict:
    collection = get_collection(collection_id)
    if name is not None:
        normalized = str(name).strip()
        if not normalized:
            raise ResourceCollectionError("清單名稱不可為空")
        if (
            ResourceCollection.objects.filter(name=normalized)
            .exclude(pk=collection.pk)
            .exists()
        ):
            raise ResourceCollectionConflictError(f"清單「{normalized}」已存在")
        collection.name = normalized
    if description is not None:
        collection.description = str(description or "").strip()
    if sort_order is not None:
        collection.sort_order = max(int(sort_order), 0)
    collection.save()
    return serialize_collection_row(collection)


def delete_collection(collection_id: int) -> None:
    collection = get_collection(collection_id)
    collection.delete()


def get_collection_detail(collection_id: int) -> dict:
    collection = get_collection(collection_id)
    items = (
        ResourceCollectionItem.objects.filter(collection=collection)
        .select_related("resource", "x_video")
        .prefetch_related("resource__genres", "x_video__creators")
        .order_by("position", "added_at")
    )
    from nassav.serializers import ResourceSummarySerializer

    payload_items = []
    for entry in items:
        if entry.x_video_id:
            subject = _serialize_x_video(entry.x_video)
        else:
            subject = cast(dict, ResourceSummarySerializer(entry.resource).data)
        payload_items.append(_serialize_item(entry, subject))
    return {
        "collection": serialize_collection_row(collection),
        "items": payload_items,
    }


def _clip_bounds(
    clip_start: float | None, clip_end: float | None
) -> tuple[float | None, float | None, str]:
    if clip_start is None and clip_end is None:
        return None, None, ""
    if clip_start is None or clip_end is None:
        raise ResourceCollectionError("片段需要起點與終點")
    start = round(float(clip_start), 3)
    end = round(float(clip_end), 3)
    if not (end > start >= 0):
        raise ResourceCollectionError("片段時間不正確")
    return start, end, f"{start:.3f}-{end:.3f}"


def _serialize_item(entry: ResourceCollectionItem, resource_payload: dict) -> dict:
    return {
        "id": entry.id,
        "position": entry.position,
        "added_at": entry.added_at.isoformat() if entry.added_at else None,
        "clip_start": entry.clip_start,
        "clip_end": entry.clip_end,
        "resource": resource_payload,
    }


def _serialize_x_video(video: XVideo) -> dict:
    creators = [
        {
            "id": creator.id,
            "name": creator.name,
            "has_avatar": bool(creator.avatar_filename),
        }
        for creator in video.creators.all()
    ]
    return {
        "avid": f"x:{video.id}",
        "media_kind": "x",
        "x_video_id": video.id,
        "title": video.title or "",
        "original_title": video.title or "",
        "source_title": video.title or "",
        "translated_title": video.title or "",
        "has_video": bool(video.file_exists),
        "file_exists": bool(video.file_exists),
        "has_cover": bool(video.cover_filename),
        "duration": video.duration,
        "rating": int(video.rating or 0),
        "is_favorite": bool(video.is_favorite),
        "relative_path": video.relative_path or "",
        "playback_url": f"/nassav/api/xvideos/{video.id}/stream",
        "creators": creators,
    }


def _entry_avid(entry: ResourceCollectionItem) -> str:
    if entry.x_video_id:
        return f"x:{entry.x_video_id}"
    return entry.resource.avid


def _resolve_target(avid: str) -> tuple[AVResource | None, XVideo | None, str]:
    raw = str(avid or "").strip()
    if not raw:
        raise ResourceCollectionError("缺少 avid")
    x_match = _X_AVID.fullmatch(raw)
    if x_match:
        video = XVideo.objects.filter(pk=int(x_match.group(1))).first()
        if video is None:
            raise ResourceCollectionError(f"X 影片 {raw} 不存在")
        return None, video, f"x:{video.id}"
    resource = AVResource.objects.filter(avid__iexact=raw).first()
    if resource is None:
        raise ResourceCollectionError(f"資源 {raw.upper()} 不存在")
    return resource, None, resource.avid


def add_collection_item(
    collection_id: int,
    avid: str,
    *,
    clip_start: float | None = None,
    clip_end: float | None = None,
) -> dict:
    collection = get_collection(collection_id)
    resource, video, canonical = _resolve_target(avid)
    start, end, clip_key = _clip_bounds(clip_start, clip_end)
    existing_query = ResourceCollectionItem.objects.filter(
        collection=collection, clip_key=clip_key
    )
    if video is not None:
        existing_query = existing_query.filter(x_video=video)
    else:
        existing_query = existing_query.filter(resource=resource)
    existing = existing_query.first()
    if existing:
        return {
            "added": False,
            "item": _serialize_item(existing, {"avid": canonical}),
        }

    max_position = (
        ResourceCollectionItem.objects.filter(collection=collection)
        .aggregate(max_pos=Max("position"))
        .get("max_pos")
    )
    next_position = int(max_position or 0) + 1
    item = ResourceCollectionItem.objects.create(
        collection=collection,
        resource=resource,
        x_video=video,
        position=next_position,
        clip_start=start,
        clip_end=end,
        clip_key=clip_key,
    )
    ResourceCollection.objects.filter(pk=collection.pk).update(
        updated_at=timezone.now()
    )
    return {
        "added": True,
        "item": _serialize_item(item, {"avid": canonical}),
    }


def remove_collection_item(
    collection_id: int,
    avid: str,
    *,
    clip_start: float | None = None,
    clip_end: float | None = None,
) -> bool:
    collection = get_collection(collection_id)
    resource, video, _canonical = _resolve_target(avid)
    _, _, clip_key = _clip_bounds(clip_start, clip_end)
    query = ResourceCollectionItem.objects.filter(
        collection=collection, clip_key=clip_key
    )
    if video is not None:
        query = query.filter(x_video=video)
    else:
        query = query.filter(resource=resource)
    deleted, _ = query.delete()
    if deleted:
        ResourceCollection.objects.filter(pk=collection.pk).update(
            updated_at=timezone.now()
        )
    return bool(deleted)


def reorder_collection_items(collection_id: int, avids: list[str]) -> dict:
    collection = get_collection(collection_id)
    normalized = [str(a or "").strip().upper() for a in avids if str(a or "").strip()]
    if not normalized:
        raise ResourceCollectionError("排序列表不可為空")

    items = list(
        ResourceCollectionItem.objects.filter(collection=collection)
        .select_related("resource", "x_video")
        .order_by("position", "added_at")
    )
    by_avid = {_entry_avid(item).upper(): item for item in items}
    if len(by_avid) != len(items):
        raise ResourceCollectionError("清單含有同一作品的多個片段，無法只按番號排序")
    if set(normalized) != set(by_avid.keys()):
        raise ResourceCollectionError("排序必須包含清單內所有項目且不可重複")

    with transaction.atomic():
        for index, avid in enumerate(normalized, start=1):
            entry = by_avid[avid]
            if entry.position != index:
                entry.position = index
                entry.save(update_fields=["position"])
        ResourceCollection.objects.filter(pk=collection.pk).update(
            updated_at=timezone.now()
        )

    return get_collection_detail(collection_id)


def membership_for_avid(avid: str) -> dict:
    resource, video, canonical = _resolve_target(avid)
    if video is not None:
        rows = list(
            ResourceCollectionItem.objects.filter(x_video=video).order_by(
                "collection_id", "clip_key"
            )
        )
    else:
        rows = list(
            ResourceCollectionItem.objects.filter(resource=resource).order_by(
                "collection_id", "clip_key"
            )
        )
    return {
        "avid": canonical,
        "collection_ids": [row.collection_id for row in rows if not row.clip_key],
        "clips": [
            {
                "collection_id": row.collection_id,
                "clip_start": row.clip_start,
                "clip_end": row.clip_end,
            }
            for row in rows
            if row.clip_key
        ],
    }

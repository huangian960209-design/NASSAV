"""Validate and apply resource user edits through a single transactional entry."""

from django.db import transaction

from nassav.models import AVResource
from nassav.playback_progress import (
    normalize_playback_position,
    parse_client_updated_at,
    apply_playback_progress_update,
    StaleProgressError,
)
from nassav.resource_production import (
    apply_user_production,
    ensure_original_work_link,
    normalize_production_update,
    production_response_fields,
)
from nassav.resource_user_fields import (
    normalize_rating,
    normalize_region,
    normalize_translated_title,
    normalize_user_note,
)


def user_response_fields(resource) -> dict:
    return {
        "rating": resource.rating,
        "user_note": resource.user_note,
        "region": resource.region,
        "translated_title": resource.translated_title or "",
        "translation_status": resource.translation_status,
        "playback_position_seconds": resource.playback_position_seconds,
        "watch_count": resource.watch_count,
        "last_watched_at": resource.last_watched_at.isoformat()
        if resource.last_watched_at
        else None,
        **production_response_fields(resource),
    }


def update_resource_fields(avid: str, data: dict) -> dict:
    if not isinstance(data, dict):
        raise ValueError("更新内容必须是对象")
    normalized = {}
    for field in ("watched", "is_favorite"):
        if field in data:
            if not isinstance(data[field], bool):
                raise ValueError(f"{field} 参数必须是布尔值")
            normalized[field] = data[field]
    for field, validator in (
        ("rating", normalize_rating),
        ("user_note", normalize_user_note),
        ("region", normalize_region),
        ("translated_title", normalize_translated_title),
    ):
        if field in data:
            normalized[field] = validator(data[field])
    production = normalize_production_update(data)
    progress = {}
    if "playback_position_seconds" in data:
        progress["position_seconds"] = normalize_playback_position(
            data["playback_position_seconds"]
        )
    for field in ("increment_watch_count", "reset_playback_position"):
        if field in data:
            if not isinstance(data[field], bool):
                raise ValueError(f"{field} 参数必须是布尔值")
            progress[field] = data[field]
    if not normalized and not production and not progress:
        raise ValueError("未提供任何要更新的字段")
    with transaction.atomic():
        resource = AVResource.objects.select_for_update().get(avid=avid.upper())
        ensure_original_work_link(resource, production)
        for field, value in normalized.items():
            setattr(resource, field, value)
        if "translated_title" in normalized:
            resource.translation_status = "completed"
        if production:
            apply_user_production(resource, production)
        stale = False
        if progress:
            try:
                apply_playback_progress_update(
                    resource,
                    **progress,
                    client_updated_at=parse_client_updated_at(
                        data.get("client_updated_at")
                    ),
                )
            except StaleProgressError:
                stale = True
                apply_playback_progress_update(
                    resource,
                    increment_watch_count=progress.get("increment_watch_count", False),
                )
        resource.save()
        return {
            "avid": resource.avid,
            "watched": resource.watched,
            "is_favorite": resource.is_favorite,
            "stale": stale,
            **user_response_fields(resource),
        }

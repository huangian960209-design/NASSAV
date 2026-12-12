"""手動製作資訊：演員、系列、導演、製作商、發行商、類別、原作漫畫連結。"""

import re
from urllib.parse import urlsplit

from loguru import logger

from nassav.models import AVResource, Actor, Genre, Publisher

MAX_ACTOR_NAME_LENGTH = 200
MAX_GENRE_NAME_LENGTH = 100
MAX_PUBLISHER_NAME_LENGTH = 200
MAX_DIRECTOR_LENGTH = 200
MAX_STUDIO_LENGTH = 200
MAX_SERIES_LENGTH = 512
MAX_ORIGINAL_WORK_URL_LENGTH = 1024
MAX_ACTOR_COUNT = 30
MAX_GENRE_COUNT = 40

PRODUCTION_FIELDS = (
    "actors",
    "genres",
    "director",
    "studio",
    "label",
    "series",
    "original_work_url",
)
_NAME_SPLIT = re.compile(r"[,，、;；\n]+")


def is_original_work_genre(name: str) -> bool:
    """類別名稱為「原作」，或像「原作コラボ」這樣以原作開頭。"""
    text = str(name or "").strip()
    return text == "原作" or text.startswith("原作")


def genres_include_original_work(names) -> bool:
    return any(is_original_work_genre(name) for name in names or [])


def _normalize_text(value, *, field: str, max_length: int) -> str:
    if value is None:
        return ""
    if not isinstance(value, str):
        raise ValueError(f"{field} must be a string")
    text = " ".join(value.replace("\r\n", "\n").split())
    if len(text) > max_length:
        raise ValueError(f"{field} must be at most {max_length} characters")
    return text


def _coerce_name(item, field: str) -> str:
    if isinstance(item, dict):
        item = item.get("name")
    if item is None:
        return ""
    if not isinstance(item, str):
        raise ValueError(f"{field} must be a list of strings")
    return " ".join(item.replace("\r\n", " ").split())


def _normalize_name_list(
    value,
    *,
    field: str,
    max_length: int,
    max_items: int,
) -> list[str]:
    if value is None:
        raw_items: list = []
    elif isinstance(value, str):
        raw_items = _NAME_SPLIT.split(value)
    elif isinstance(value, list):
        raw_items = value
    else:
        raise ValueError(f"{field} must be a list of strings")

    names: list[str] = []
    seen: set[str] = set()
    for item in raw_items:
        name = _coerce_name(item, field)
        if not name or name in seen:
            continue
        if len(name) > max_length:
            raise ValueError(f"{field} name must be at most {max_length} characters")
        seen.add(name)
        names.append(name)
    if len(names) > max_items:
        raise ValueError(f"{field} must contain at most {max_items} names")
    return names


def _normalize_original_work_url(value) -> str:
    if value is None:
        return ""
    if not isinstance(value, str):
        raise ValueError("original_work_url must be a string")
    text = value.strip()
    if not text:
        return ""
    if len(text) > MAX_ORIGINAL_WORK_URL_LENGTH:
        raise ValueError(
            "original_work_url must be at most "
            f"{MAX_ORIGINAL_WORK_URL_LENGTH} characters"
        )
    parsed = urlsplit(text)
    if parsed.scheme not in {"http", "https"} or not parsed.netloc:
        raise ValueError("original_work_url must be an http(s) URL")
    return text


def normalize_production_update(data: dict) -> dict:
    """只正規化 payload 裡有出現的欄位；空字串代表清除。"""
    if not isinstance(data, dict):
        raise ValueError("production fields must be an object")

    normalized: dict = {}
    if "actors" in data:
        normalized["actors"] = _normalize_name_list(
            data.get("actors"),
            field="actors",
            max_length=MAX_ACTOR_NAME_LENGTH,
            max_items=MAX_ACTOR_COUNT,
        )
    if "genres" in data:
        normalized["genres"] = _normalize_name_list(
            data.get("genres"),
            field="genres",
            max_length=MAX_GENRE_NAME_LENGTH,
            max_items=MAX_GENRE_COUNT,
        )
    if "director" in data:
        normalized["director"] = _normalize_text(
            data.get("director"),
            field="director",
            max_length=MAX_DIRECTOR_LENGTH,
        )
    if "studio" in data:
        normalized["studio"] = _normalize_text(
            data.get("studio"),
            field="studio",
            max_length=MAX_STUDIO_LENGTH,
        )
    if "label" in data:
        normalized["label"] = _normalize_text(
            data.get("label"),
            field="label",
            max_length=MAX_PUBLISHER_NAME_LENGTH,
        )
    if "series" in data:
        normalized["series"] = _normalize_text(
            data.get("series"),
            field="series",
            max_length=MAX_SERIES_LENGTH,
        )
    if "original_work_url" in data:
        normalized["original_work_url"] = _normalize_original_work_url(
            data.get("original_work_url")
        )
    return normalized


def ensure_original_work_link(resource: AVResource, normalized: dict) -> None:
    """有漫畫連結時，這部作品的類別必須包含原作。"""
    url = str(normalized.get("original_work_url") or "")
    if not url:
        return
    if "genres" in normalized:
        names = normalized["genres"]
    else:
        names = list(resource.genres.values_list("name", flat=True))
    if not genres_include_original_work(names):
        raise ValueError("仅当类别包含「原作」时可以设置漫画链接")


def _replace_named(manager, model, names: list[str]) -> None:
    objects = []
    for name in names:
        if model is Actor:
            from nassav.actor_identity import resolve_actor

            obj = resolve_actor(name)
        elif model is Genre:
            from nassav.genre_identity import resolve_genre

            obj = resolve_genre(name)
        else:
            obj, _created = model.objects.get_or_create(name=name)
        objects.append(obj)
    manager.set(objects)


def apply_user_production(
    resource: AVResource,
    normalized: dict,
    *,
    record_override: bool = True,
) -> None:
    """寫入這部作品的製作資訊，並在需要時記下手動覆蓋。"""
    metadata = dict(resource.metadata) if isinstance(resource.metadata, dict) else {}
    overrides = dict(metadata.get("user_production") or {})

    if "director" in normalized:
        metadata["director"] = normalized["director"]
        if record_override:
            overrides["director"] = normalized["director"]
    if "studio" in normalized:
        metadata["studio"] = normalized["studio"]
        if record_override:
            overrides["studio"] = normalized["studio"]
    if "series" in normalized:
        metadata["series"] = normalized["series"]
        if record_override:
            overrides["series"] = normalized["series"]
    if "label" in normalized:
        metadata["label"] = normalized["label"]
        if record_override:
            overrides["label"] = normalized["label"]
        if normalized["label"]:
            publisher, _created = Publisher.objects.get_or_create(
                name=normalized["label"]
            )
            resource.publishers.set([publisher])
        else:
            resource.publishers.clear()
    if "actors" in normalized:
        metadata["actors"] = list(normalized["actors"])
        if record_override:
            overrides["actors"] = list(normalized["actors"])
        _replace_named(resource.actors, Actor, normalized["actors"])
    if "genres" in normalized:
        metadata["genres"] = list(normalized["genres"])
        if record_override:
            overrides["genres"] = list(normalized["genres"])
        _replace_named(resource.genres, Genre, normalized["genres"])
        if not genres_include_original_work(normalized["genres"]):
            normalized["original_work_url"] = ""
    if "original_work_url" in normalized:
        metadata["original_work_url"] = normalized["original_work_url"]
        if record_override:
            overrides["original_work_url"] = normalized["original_work_url"]

    if record_override:
        metadata["user_production"] = overrides
    resource.metadata = metadata


def production_response_fields(resource: AVResource) -> dict:
    metadata = resource.metadata if isinstance(resource.metadata, dict) else {}
    label = str(metadata.get("label") or "").strip()
    publisher_names = list(resource.publishers.values_list("name", flat=True))
    if not label and publisher_names:
        label = publisher_names[0]
    return {
        "director": str(metadata.get("director") or ""),
        "studio": str(metadata.get("studio") or ""),
        "label": label,
        "series": str(metadata.get("series") or ""),
        "actors": list(resource.actors.values_list("name", flat=True)),
        "genres": list(resource.genres.values_list("name", flat=True)),
        "original_work_url": visible_original_work_url(resource),
    }


def visible_original_work_url(resource: AVResource) -> str:
    """只在類別仍包含原作時回傳已保存的漫畫連結。"""
    metadata = resource.metadata if isinstance(resource.metadata, dict) else {}
    url = str(metadata.get("original_work_url") or "").strip()
    if not url:
        return ""
    names = list(resource.genres.values_list("name", flat=True))
    if not genres_include_original_work(names):
        return ""
    return url


def preserve_user_production(existing_metadata, metadata: dict) -> dict:
    """刮削覆寫 metadata 時保留使用者手動改過的欄位紀錄。"""
    if not isinstance(existing_metadata, dict):
        return metadata
    saved = existing_metadata.get("user_production")
    if not isinstance(saved, dict) or not saved:
        return metadata
    copied = dict(saved)
    for key in ("actors", "genres"):
        if isinstance(copied.get(key), list):
            copied[key] = list(copied[key])
    metadata["user_production"] = copied
    return metadata


def reapply_user_production(resource: AVResource) -> bool:
    """把已保存的手動製作資訊蓋回剛刮削進來的 metadata 與關聯。"""
    metadata = resource.metadata if isinstance(resource.metadata, dict) else None
    saved = metadata.get("user_production") if metadata else None
    if not isinstance(saved, dict) or not saved:
        return False
    try:
        normalized = normalize_production_update(saved)
    except ValueError as exc:
        logger.warning(f"[ResourceService] 略過無效的手動製作資訊: {exc}")
        return False
    if not normalized:
        return False
    apply_user_production(resource, normalized, record_override=False)
    resource.save(update_fields=["metadata"])
    return True

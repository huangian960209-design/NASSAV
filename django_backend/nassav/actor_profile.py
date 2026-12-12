"""演員個人資料：中文名、英文名、生日、身材與手動收錄數量。年齡和星座由生日計算。"""

from __future__ import annotations

import re
from datetime import date, datetime

from django.utils import timezone

from nassav.models import Actor

_CUP_PATTERN = re.compile(r"^[A-Z]{1,4}$")
_ZODIAC_BOUNDS = (
    (1, 19, "摩羯座"),
    (2, 18, "水瓶座"),
    (3, 20, "雙魚座"),
    (4, 19, "牡羊座"),
    (5, 20, "金牛座"),
    (6, 21, "雙子座"),
    (7, 22, "巨蟹座"),
    (8, 22, "獅子座"),
    (9, 22, "處女座"),
    (10, 23, "天秤座"),
    (11, 22, "天蠍座"),
    (12, 21, "射手座"),
    (12, 31, "摩羯座"),
)
_NAME_FIELDS = {
    "name_zh": "中文名",
    "name_en": "英文名",
}
_EDITABLE_FIELDS = {
    "birthday",
    "height_cm",
    "bust_cm",
    "waist_cm",
    "hip_cm",
    "cup_size",
    "catalog_work_count",
    "catalog_photo_count",
    *_NAME_FIELDS,
}
_MEASUREMENT_LIMITS = {
    "height_cm": ("身長", 100, 250),
    "bust_cm": ("胸圍", 40, 200),
    "waist_cm": ("腰圍", 40, 200),
    "hip_cm": ("臀圍", 40, 200),
    "catalog_work_count": ("作品數", 0, 100_000),
    "catalog_photo_count": ("寫真數", 0, 100_000),
}


class ActorProfileError(ValueError):
    """使用者提交的個人資料無法保存。"""


def zodiac_name(birthday: date) -> str:
    for month, day, name in _ZODIAC_BOUNDS:
        if (birthday.month, birthday.day) <= (month, day):
            return name
    return "摩羯座"


def age_years(birthday: date, today: date | None = None) -> int | None:
    current = today or timezone.localdate()
    years = current.year - birthday.year
    if (current.month, current.day) < (birthday.month, birthday.day):
        years -= 1
    if years < 0:
        return None
    return years


def actor_profile_dict(actor: Actor) -> dict:
    birthday = actor.birthday
    return {
        "birthday": birthday.isoformat() if birthday else None,
        "age": age_years(birthday) if birthday else None,
        "zodiac": zodiac_name(birthday) if birthday else None,
        "height_cm": actor.height_cm,
        "bust_cm": actor.bust_cm,
        "waist_cm": actor.waist_cm,
        "hip_cm": actor.hip_cm,
        "cup_size": actor.cup_size or "",
        "name_zh": actor.name_zh or "",
        "name_en": actor.name_en or "",
        "catalog_work_count": actor.catalog_work_count,
        "catalog_photo_count": actor.catalog_photo_count,
    }


def update_actor_profile(actor: Actor, payload: object) -> dict:
    if not isinstance(payload, dict):
        raise ActorProfileError("資料格式不正確")
    unknown = set(payload) - _EDITABLE_FIELDS
    if unknown:
        raise ActorProfileError("包含無法辨識的欄位")

    changed: list[str] = []
    if "birthday" in payload:
        actor.birthday = _parse_birthday(payload["birthday"])
        changed.append("birthday")
    for field, (label, minimum, maximum) in _MEASUREMENT_LIMITS.items():
        if field not in payload:
            continue
        setattr(
            actor,
            field,
            _parse_optional_int(payload[field], label, minimum, maximum),
        )
        changed.append(field)
    if "cup_size" in payload:
        actor.cup_size = _parse_cup(payload["cup_size"])
        changed.append("cup_size")
    for field, label in _NAME_FIELDS.items():
        if field not in payload:
            continue
        setattr(actor, field, _parse_display_name(payload[field], label))
        changed.append(field)

    if changed:
        actor.save(update_fields=[*changed, "updated_at"])
    return actor_profile_dict(actor)


def _parse_birthday(value: object) -> date | None:
    if value is None or value == "":
        return None
    if not isinstance(value, str):
        raise ActorProfileError("生日格式需為 YYYY-MM-DD")
    try:
        parsed = datetime.strptime(value.strip(), "%Y-%m-%d").date()
    except ValueError as exc:
        raise ActorProfileError("生日格式需為 YYYY-MM-DD") from exc
    if parsed.year < 1900:
        raise ActorProfileError("生日年份需在 1900 之後")
    if parsed > timezone.localdate():
        raise ActorProfileError("生日不能晚於今天")
    return parsed


def _parse_optional_int(
    value: object, label: str, minimum: int, maximum: int
) -> int | None:
    if value is None or value == "":
        return None
    if isinstance(value, (bool, float)):
        raise ActorProfileError(f"{label}必須是整數")
    if isinstance(value, str):
        text = value.strip()
        if not text:
            return None
        if not text.isdigit():
            raise ActorProfileError(f"{label}必須是整數")
        number = int(text)
    elif isinstance(value, int):
        number = value
    else:
        raise ActorProfileError(f"{label}必須是整數")
    if number < minimum or number > maximum:
        raise ActorProfileError(f"{label}需介於 {minimum} 到 {maximum}")
    return number


def _parse_display_name(value: object, label: str) -> str:
    if value is None:
        return ""
    text = re.sub(r"\s+", " ", str(value)).strip()
    if not text:
        return ""
    if len(text) > 80:
        raise ActorProfileError(f"{label}請勿超過 80 個字")
    if re.search(r"[\x00-\x1f]", text):
        raise ActorProfileError(f"{label}含有無法使用的字元")
    return text


def _parse_cup(value: object) -> str:
    if value is None:
        return ""
    text = str(value).strip().upper()
    if not text:
        return ""
    if not _CUP_PATTERN.match(text):
        raise ActorProfileError("罩杯請使用英文字母，例如 E")
    return text

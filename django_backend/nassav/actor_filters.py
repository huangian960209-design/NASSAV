"""演員庫篩選：罩杯、年齡（5 年）、身高（5 公分）。"""

from __future__ import annotations

import re
from datetime import date, timedelta

from django.db.models import Count, QuerySet
from django.utils import timezone

from nassav.actor_profile import age_years
from nassav.models import Actor

_CUP_PATTERN = re.compile(r"^[A-Z]{1,4}$")
_INTERVAL_PATTERN = re.compile(r"^(\d{1,3})-(\d{1,3})$")
_INTERVAL_SPAN = 4


class ActorFilterError(ValueError):
    """篩選參數無法套用。"""


def _shift_years(day: date, years: int) -> date:
    try:
        return day.replace(year=day.year - years)
    except ValueError:
        return day.replace(year=day.year - years, day=28)


def birthday_for_age(age: int, today: date | None = None) -> date:
    """回傳在 today 當天剛好滿 age 歲的生日。"""
    return _shift_years(today or timezone.localdate(), age)


def parse_five_step_interval(value: str) -> tuple[int, int] | None:
    """解析對齊 5 的閉區間，例如 20-24、160-164。格式不對回傳 None。"""
    match = _INTERVAL_PATTERN.fullmatch(value.strip())
    if match is None:
        return None
    start = int(match.group(1))
    end = int(match.group(2))
    if start % 5 != 0 or end != start + _INTERVAL_SPAN:
        return None
    return start, end


def five_step_bucket(value: int) -> tuple[int, int]:
    start = (value // 5) * 5
    return start, start + _INTERVAL_SPAN


def birthday_range_for_ages(
    age_min: int, age_max: int, today: date
) -> tuple[date, date]:
    """含首尾。age_min 到 age_max 歲的人，生日落在這個閉區間。"""
    latest = _shift_years(today, age_min)
    earliest = _shift_years(today, age_max + 1) + timedelta(days=1)
    return earliest, latest


def library_actors() -> QuerySet[Actor]:
    return Actor.objects.annotate(resource_count=Count("resources")).filter(
        resource_count__gt=0
    )


def apply_actor_filters(
    qs: QuerySet[Actor],
    *,
    cup_size: str = "",
    age: str = "",
    height: str = "",
    today: date | None = None,
) -> QuerySet[Actor]:
    cup = cup_size.strip().upper()
    if cup:
        if _CUP_PATTERN.fullmatch(cup) is None:
            raise ActorFilterError("罩杯格式不正確")
        qs = qs.filter(cup_size__iexact=cup)

    if age.strip():
        bucket = parse_five_step_interval(age)
        if bucket is None:
            raise ActorFilterError("年齡需為 5 年區間，例如 20-24")
        current = today or timezone.localdate()
        earliest, latest = birthday_range_for_ages(bucket[0], bucket[1], current)
        qs = qs.filter(birthday__gte=earliest, birthday__lte=latest)

    if height.strip():
        bucket = parse_five_step_interval(height)
        if bucket is None:
            raise ActorFilterError("身高需為 5 公分區間，例如 160-164")
        qs = qs.filter(height_cm__gte=bucket[0], height_cm__lte=bucket[1])
    return qs


def _cup_sort_key(cup: str) -> tuple[int, str]:
    return (len(cup), cup)


def actor_filter_facets(today: date | None = None) -> dict:
    """只統計已有作品的演員，且只列出實際有人的區間。"""
    current = today or timezone.localdate()
    cups: set[str] = set()
    ages: set[tuple[int, int]] = set()
    heights: set[tuple[int, int]] = set()
    for birthday, height_cm, cup_size in library_actors().values_list(
        "birthday", "height_cm", "cup_size"
    ):
        cup = (cup_size or "").strip().upper()
        if _CUP_PATTERN.fullmatch(cup):
            cups.add(cup)
        if birthday is not None:
            age = age_years(birthday, current)
            if age is not None:
                ages.add(five_step_bucket(age))
        if height_cm:
            heights.add(five_step_bucket(int(height_cm)))

    return {
        "cup_sizes": [
            {"value": cup, "label": cup} for cup in sorted(cups, key=_cup_sort_key)
        ],
        "ages": [
            {"value": f"{start}-{end}", "label": f"{start}–{end} 歲"}
            for start, end in sorted(ages)
        ],
        "heights": [
            {"value": f"{start}-{end}", "label": f"{start}–{end} cm"}
            for start, end in sorted(heights)
        ],
    }

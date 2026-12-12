"""Bounded ingestion, incremental daily aggregation and deterministic insights."""

import math
from abc import ABC, abstractmethod
from collections import Counter
from datetime import datetime, timedelta
from hashlib import sha256
from uuid import UUID

from django.db import transaction
from django.db.models import Min
from django.utils import timezone

from .analytics_models import (
    AchievementRecord,
    AnalyticsEvent,
    AnalyticsSettings,
    PeriodicRecap,
    VideoDailyStat,
    WatchSession,
)
from .analytics_rules import ACHIEVEMENTS, DEFAULT_WEIGHTS, NARRATIVES
from .models import AVResource, ResourceCollectionItem, XVideo

PLAYER_EVENTS = {
    "PLAY",
    "PAUSE",
    "HEARTBEAT",
    "SEEK",
    "ENDED",
    "EXIT",
    "LOOP",
    "SPEED_CHANGE",
    "BUFFER_START",
    "BUFFER_END",
    "SEGMENT_PLAY",
    "SEGMENT_LOOP",
}
LIBRARY_EVENTS = {
    "ADD_VIDEO",
    "FAVORITE",
    "UNFAVORITE",
    "SEARCH",
    "CLICK",
    "TAG",
    "CREATE_SEGMENT",
    "PHOTO_VIEW",
    "PHOTO_DOWNLOAD",
    "CREATE_PLAYLIST",
}


class AnalyticsInputError(ValueError):
    """An invalid analytics sample; HTTP callers consistently return 400."""


def merge_ranges(ranges):
    result = []
    for start, end in sorted(ranges):
        if end <= start:
            continue
        if result and start <= result[-1][1] + 0.05:
            result[-1][1] = max(result[-1][1], end)
        else:
            result.append([start, end])
    return result


def number(value, low: float = 0, high: float = 518400):
    if isinstance(value, bool):
        raise AnalyticsInputError("數值格式不正確")
    try:
        value = float(value)
    except (TypeError, ValueError, OverflowError) as exc:
        raise ValueError("數值格式不正確") from exc
    if not math.isfinite(value) or not low <= value <= high:
        raise ValueError("數值超出範圍")
    return value


def metadata(target):
    if target == "library":
        return {}
    if target.startswith("x:"):
        try:
            item = XVideo.objects.prefetch_related("creators", "tags").get(
                pk=int(target[2:])
            )
        except (ValueError, XVideo.DoesNotExist) as exc:
            raise ValueError("影片不存在") from exc
        return {
            "title": item.title,
            "duration": item.duration or 0,
            "people": list(item.creators.values_list("name", flat=True)),
            "tags": list(item.tags.values_list("name", flat=True)),
            "favorite": item.is_favorite,
            "url": f"/x/videos/{item.pk}",
        }
    try:
        item = AVResource.objects.prefetch_related("actors", "genres").get(avid=target)
    except AVResource.DoesNotExist as exc:
        raise ValueError("影片不存在") from exc
    return {
        "title": item.original_title,
        "duration": item.duration or 0,
        "people": list(item.actors.values_list("name", flat=True)),
        "tags": list(item.genres.values_list("name", flat=True)),
        "favorite": item.is_favorite,
        "url": f"/resource/{item.avid}",
    }


def validate_event(raw):
    if not isinstance(raw, dict):
        raise AnalyticsInputError("事件格式不正確")
    try:
        event_id, session = UUID(str(raw.get("id"))), UUID(str(raw.get("session")))
        at = datetime.fromtimestamp(
            number(raw.get("at"), 1, 1e14) / 1000, tz=timezone.get_current_timezone()
        )
    except (ValueError, OverflowError, OSError) as exc:
        raise ValueError("事件 ID 或時間不正確") from exc
    now = timezone.now()
    if at > now + timedelta(minutes=5) or at < now - timedelta(days=7):
        raise ValueError("事件時間必須位於最近七天內")
    kind, target = raw.get("kind"), raw.get("target")
    if (
        not isinstance(kind, str)
        or kind not in PLAYER_EVENTS | LIBRARY_EVENTS
        or not isinstance(target, str)
        or len(target) > 200
    ):
        raise ValueError("事件種類或影片代號不正確")
    if target == "library" and kind in PLAYER_EVENTS:
        raise ValueError("播放事件必須指定影片")
    payload = raw.get("payload", {})
    if not isinstance(payload, dict):
        raise AnalyticsInputError("事件內容不正確")
    clean = {}
    if "start" in payload or "end" in payload:
        if kind not in PLAYER_EVENTS:
            raise ValueError("只有播放事件可以包含觀看區間")
        start, end = number(payload.get("start")), number(payload.get("end"))
        elapsed = number(payload.get("elapsed"), 0, 30)
        rate = number(payload.get("rate", 1), 0.0625, 16)
        if end < start or end - start > elapsed * rate + 0.5:
            raise ValueError("播放區間不連續")
        clean = {"start": start, "end": end, "elapsed": elapsed, "rate": rate}
    if kind == "SEEK":
        clean["skipped"] = number(payload.get("skipped", 0))
    return {
        "id": event_id,
        "session": session,
        "occurred_at": min(at, now),
        "kind": kind,
        "target": target,
        "payload": clean,
    }


def aggregate(event, meta):
    """Increment daily rows at ingest; dashboard never scans raw events."""
    at = timezone.localtime(event.occurred_at)
    payload = event.payload
    start, end = payload.get("start", 0), payload.get("end", 0)
    duration = meta.get("duration", 0)
    if duration:
        start, end = min(start, duration), min(end, duration)
    content = max(0, end - start)
    elapsed = min(payload.get("elapsed", 0), content / payload.get("rate", 1))
    # Split samples crossing local midnight/hour so time distributions remain exact.
    cursor = at - timedelta(seconds=elapsed)
    parts = []
    if elapsed:
        while cursor < at:
            boundary = cursor.replace(minute=0, second=0, microsecond=0) + timedelta(
                hours=1
            )
            stop = min(at, boundary)
            seconds = (stop - cursor).total_seconds()
            parts.append((cursor, seconds, seconds / elapsed))
            cursor = stop
    else:
        parts = [(at, 0, 0)]
    offset = start
    for stamp, seconds, fraction in parts:
        stat, _ = VideoDailyStat.objects.get_or_create(
            day=stamp.date(), target=event.target
        )
        stat.metadata = meta
        stat.seconds += seconds
        stat.content_seconds += content * fraction
        if stamp == parts[-1][0]:
            stat.skipped_seconds += payload.get("skipped", 0)
            stat.actions[event.kind] = stat.actions.get(event.kind, 0) + 1
        if seconds:
            stop = offset + content * fraction
            stat.ranges = merge_ranges([*stat.ranges, [offset, stop]])
            stat.hours[str(stamp.hour)] = stat.hours.get(str(stamp.hour), 0) + seconds
            for index in range(int(offset // 5), math.ceil(stop / 5)):
                overlap = max(0, min(stop, (index + 1) * 5) - max(offset, index * 5))
                key = str(index)
                stat.bins[key] = stat.bins.get(key, 0) + overlap / 5
            offset = stop
        stat.save()
    if event.kind in PLAYER_EVENTS:
        session, created = WatchSession.objects.get_or_create(
            pk=event.session,
            defaults={"target": event.target, "started_at": at, "last_at": at},
        )
        if not created and session.target != event.target:
            raise ValueError("工作階段的影片不可變更")
        session.started_at = min(session.started_at, at)
        session.last_at = max(session.last_at, at)
        session.seconds += elapsed
        session.save()


@transaction.atomic
def ingest(events, generation):
    if not isinstance(events, list) or len(events) > 100:
        raise ValueError("每批最多 100 個事件")
    if not isinstance(generation, int) or isinstance(generation, bool):
        raise AnalyticsInputError("generation 必須為整數")
    config, _ = AnalyticsSettings.objects.get_or_create(pk=1)
    config = AnalyticsSettings.objects.select_for_update().get(pk=1)
    if not config.enabled or generation != config.generation:
        return {"accepted": 0, "discarded": len(events)}
    validated = [validate_event(raw) for raw in events]
    metas = {
        target: metadata(target) for target in {event["target"] for event in validated}
    }
    count = 0
    for data in validated:
        event, created = AnalyticsEvent.objects.get_or_create(
            pk=data["id"], defaults=data
        )
        if created:
            aggregate(event, metas[event.target])
            count += 1
    return {"accepted": count, "duplicates": len(events) - count}


def period_bounds(params):
    today = timezone.localdate()
    try:
        start = datetime.strptime(
            params.get("start", f"{today.year}-01-01"), "%Y-%m-%d"
        ).date()
        end = datetime.strptime(params.get("end", today.isoformat()), "%Y-%m-%d").date()
    except (TypeError, ValueError) as exc:
        raise ValueError("日期格式須為 YYYY-MM-DD") from exc
    if end < start or (end - start).days > 3660:
        raise ValueError("日期區間須為 0～3660 天")
    return start, end


class InsightsProvider(ABC):
    """Providers receive statistics only; no mutation methods or AI dependency."""

    @abstractmethod
    def analyze(self, statistics):
        raise NotImplementedError


class RuleBasedInsightsProvider(InsightsProvider):
    def analyze(self, statistics):
        s = statistics
        if s["watch_seconds"] < 600 or s["videos"] < 3:
            return {
                "personalities": [],
                "narrative": "累積更多實際播放紀錄後，這裡會呈現你的觀看偏好。",
            }
        total = s["watch_seconds"]
        scores = {
            "深夜旅人": min(100, s["night_seconds"] / total / 0.6 * 100),
            "忠實鑑賞家": min(
                100, s["replay_seconds"] / max(s["content_seconds"], 1) * 200
            ),
            "無界探索者": min(100, s["tags"] * 5),
            "細節鑑賞家": min(100, s["segment_loops"] * 10),
            "專情收藏家": min(100, s["top_person_ratio"] * 100),
            "沉浸觀影者": max(
                0,
                s["coverage_ratio"] * 100
                - s["skipped_seconds"] / max(s["content_seconds"], 1) * 100,
            ),
            "自由漫遊者": min(100, s["videos"] / max(total / 600, 1) * 50),
            "典藏策展人": min(100, s["curation_actions"] * 5),
        }
        ranked = sorted(scores.items(), key=lambda pair: (-pair[1], pair[0]))[:2]
        category = (
            "night"
            if s["night_seconds"] / total >= 0.6
            else "replay"
            if s["replay_seconds"] / max(s["content_seconds"], 1) >= 0.5
            else "explore"
            if s["tags"] >= 15
            else "default"
        )
        variants = NARRATIVES[category]
        variant = sha256(str(s.get("year", 0)).encode()).digest()[0] % len(variants)
        return {
            "personalities": [
                {"name": key, "score": round(value)} for key, value in ranked
            ],
            "narrative": f"{variants[variant]} 你探索了 {s['videos']} 部影片，留下 {round(total / 60)} 分鐘的觀看軌跡。",
        }


def overview(start, end):
    relationships = Counter()
    rows = VideoDailyStat.objects.filter(day__range=(start, end)).order_by(
        "day", "target"
    )
    videos, days, people, tags, hours, actions = (
        {},
        Counter(),
        Counter(),
        Counter(),
        Counter(),
        Counter(),
    )
    for row in rows.iterator():
        actions.update(row.actions)
        days[row.day.isoformat()] += row.seconds
        hours.update(row.hours)
        if row.target == "library":
            continue
        item = videos.setdefault(
            row.target,
            {
                "target": row.target,
                **row.metadata,
                "seconds": 0,
                "content_seconds": 0,
                "skipped_seconds": 0,
                "ranges": [],
                "bins": {},
                "last_day": row.day.isoformat(),
                "replays": 0,
            },
        )
        item["seconds"] += row.seconds
        item["content_seconds"] += row.content_seconds
        item["skipped_seconds"] += row.skipped_seconds
        item["ranges"] = merge_ranges([*item["ranges"], *row.ranges])
        item["last_day"] = row.day.isoformat()
        item["replays"] += row.actions.get("LOOP", 0) + row.actions.get(
            "SEGMENT_LOOP", 0
        )
        for person in row.metadata.get("people", []):
            for tag in row.metadata.get("tags", []):
                relationships[(person, tag)] += row.seconds
        for key, value in row.bins.items():
            item["bins"][key] = item["bins"].get(key, 0) + value
        for name in row.metadata.get("people", []):
            people[name] += row.seconds
        for name in row.metadata.get("tags", []):
            tags[name] += row.seconds
    # Reuse current library favorites, rather than maintaining a second favorite state.
    favorite_targets = set(
        AVResource.objects.filter(is_favorite=True).values_list("avid", flat=True)
    )
    favorite_targets.update(
        f"x:{pk}"
        for pk in XVideo.objects.filter(is_favorite=True).values_list("pk", flat=True)
    )
    config, _ = AnalyticsSettings.objects.get_or_create(pk=1)
    weights = config.weights or DEFAULT_WEIGHTS
    max_seconds = max((v["seconds"] for v in videos.values()), default=1) or 1
    for item in videos.values():
        item["unique_seconds"] = sum(b - a for a, b in item["ranges"])
        item["replay_seconds"] = max(
            0, item["content_seconds"] - item["unique_seconds"]
        )
        item["coverage"] = (
            min(1, item["unique_seconds"] / item["duration"])
            if item.get("duration", 0) > 0
            else None
        )
        item["favorite"] = item["target"] in favorite_targets
        age = (end - datetime.strptime(item["last_day"], "%Y-%m-%d").date()).days
        factors = {
            "time": item["seconds"] / max_seconds,
            "replay": item["replay_seconds"] / max(item["content_seconds"], 1),
            "favorite": float(item["favorite"]),
            "coverage": item["coverage"] or 0,
            "recent": 2 ** (-age / 90),
        }
        item["preference_score"] = round(
            sum(factors[key] * weights[key] for key in DEFAULT_WEIGHTS)
            / max(sum(weights.values()), 1)
            * 100,
            1,
        )
    ranked = sorted(
        (v for v in videos.values() if v["seconds"] > 0),
        key=lambda v: (-v["seconds"], v["target"]),
    )
    total = sum(days.values())
    active_days = sorted(key for key, value in days.items() if value > 0)
    streak = current = 0
    previous = None
    for day in active_days:
        date = datetime.strptime(day, "%Y-%m-%d").date()
        current = (
            current + 1 if previous and date - previous == timedelta(days=1) else 1
        )
        streak, previous = max(streak, current), date
    summary = {
        "year": start.year,
        "watch_seconds": total,
        "content_seconds": sum(v["content_seconds"] for v in ranked),
        "replay_seconds": sum(v["replay_seconds"] for v in ranked),
        "skipped_seconds": sum(v["skipped_seconds"] for v in videos.values()),
        "videos": len(ranked),
        "active_days": len(active_days),
        "streak": streak,
        "night_seconds": sum(hours.get(str(h), 0) for h in (0, 1, 2, 3, 4, 5, 23)),
        "tags": len([v for v in tags.values() if v > 0]),
        "favorites": len(favorite_targets),
        "segments": ResourceCollectionItem.objects.exclude(clip_key="").count(),
        "segment_loops": actions["SEGMENT_LOOP"],
        "max_replays": max((v["replays"] for v in videos.values()), default=0),
        "curation_actions": sum(
            actions[k] for k in ("FAVORITE", "TAG", "CREATE_SEGMENT", "CREATE_PLAYLIST")
        ),
        "top_person_ratio": min(1, max(people.values(), default=0) / max(total, 1)),
        "coverage_ratio": sum(
            v["coverage"] for v in ranked if v["coverage"] is not None
        )
        / max(sum(v["coverage"] is not None for v in ranked), 1),
    }
    first_days = dict(
        VideoDailyStat.objects.filter(target__in=videos, seconds__gt=0)
        .values("target")
        .annotate(first_day=Min("day"))
        .values_list("target", "first_day")
    )
    summary["discoveries"] = sum(start <= day <= end for day in first_days.values())
    months = {}
    for row in (
        VideoDailyStat.objects.filter(day__range=(start, end), seconds__gt=0)
        .only("day", "metadata", "seconds")
        .iterator()
    ):
        month = row.day.strftime("%Y-%m")
        counter = months.setdefault(month, Counter())
        for tag in row.metadata.get("tags", []):
            counter[tag] += row.seconds
    segments = []
    for item in ranked:
        hot = sorted(item["bins"].items(), key=lambda p: (-p[1], int(p[0])))[:3]
        for index, count in hot:
            if count > 1:
                segments.append(
                    {
                        "target": item["target"],
                        "title": item.get("title"),
                        "url": item.get("url"),
                        "start": int(index) * 5,
                        "end": min(
                            (int(index) + 1) * 5,
                            item.get("duration") or (int(index) + 1) * 5,
                        ),
                        "plays": round(count, 2),
                    }
                )

    def ranking(counter):
        return [
            {"name": name, "seconds": value}
            for name, value in counter.most_common(50)
            if value > 0
        ]

    achievement_records = AchievementRecord.objects.in_bulk(field_name="key")
    return {
        "start": start.isoformat(),
        "end": end.isoformat(),
        "summary": summary,
        "videos": ranked[:100],
        "people": ranking(people),
        "tags": ranking(tags),
        "timeline": dict(days),
        "hours": dict(hours),
        "actions": dict(actions),
        "segments": sorted(segments, key=lambda v: -v["plays"])[:30],
        "recommendations": sorted(ranked, key=lambda v: -v["preference_score"])[:12],
        "analysis": RuleBasedInsightsProvider().analyze(summary),
        "monthly_preferences": {
            month: counter.most_common(3) for month, counter in months.items()
        },
        "relationships": [
            {"person": person, "tag": tag, "seconds": value}
            for (person, tag), value in relationships.most_common(24)
            if value > 0
        ],
        "achievements": [
            {
                "key": key,
                "name": name,
                "rarity": rarity,
                "value": summary[field],
                "threshold": threshold,
                "unlocked": summary[field] >= threshold,
                "unlocked_at": record.unlocked_at.isoformat()
                if (record := achievement_records.get(key))
                else None,
            }
            for key, name, field, threshold, rarity in ACHIEVEMENTS
        ],
    }


@transaction.atomic
def recap(year, *, persist=True):
    AnalyticsSettings.objects.get_or_create(pk=1)
    AnalyticsSettings.objects.select_for_update().get(pk=1)
    key = f"year:{year}"
    existing = PeriodicRecap.objects.filter(period=key).first()
    if existing:
        return existing.snapshot
    start, end = period_bounds({"start": f"{year}-01-01", "end": f"{year}-12-31"})
    if year > timezone.localdate().year:
        raise ValueError("不可建立未來年度回顧")
    data = overview(start, end)
    s = data["summary"]
    chapters = [
        ("年度開場", str(year)),
        ("你的觀看時光", f"{s['watch_seconds'] / 60:.1f} 分鐘"),
        ("時間換算", f"{s['watch_seconds'] / 86400:.2f} 天"),
        ("年度活躍度", f"{s['active_days']} 天"),
        ("最長連續紀錄", f"{s['streak']} 天"),
        (
            "最活躍的一天",
            max(data["timeline"], key=data["timeline"].get)
            if data["timeline"] and s["active_days"]
            else "尚無觀看紀錄",
        ),
        (
            "年度觀看時段",
            f"{max(data['hours'], key=data['hours'].get)} 時"
            if data["hours"]
            else "尚無觀看紀錄",
        ),
        ("年度影片數量", str(s["videos"])),
        (
            "你的十大影片",
            "、".join(v["title"] or v["target"] for v in data["videos"][:10])
            or "等待你的首次播放",
        ),
        ("百看不厭", f"{s['replay_seconds'] / 60:.1f} 分鐘重播內容"),
        (
            "年度最愛人物",
            "、".join(v["name"] for v in data["people"][:3]) or "尚無人物紀錄",
        ),
        (
            "年度熱門標籤",
            "、".join(v["name"] for v in data["tags"][:5]) or "尚無標籤紀錄",
        ),
        ("年度精彩片段", f"{len(data['segments'])} 個熱門區間"),
        ("年度新發現", f"{s['discoveries']} 部首次記錄觀看的影片"),
        ("年度收藏", f"{data['actions'].get('FAVORITE', 0)} 次收藏操作"),
        ("你的影片宇宙", f"{len(data['people'])} 位人物 · {s['tags']} 種標籤"),
        (
            "偏好演化",
            "；".join(
                f"{month}：" + "、".join(tag for tag, _ in tags)
                for month, tags in sorted(data["monthly_preferences"].items())
            )
            or "資料仍在累積",
        ),
        (
            "年度觀看人格",
            "、".join(v["name"] for v in data["analysis"]["personalities"])
            or "資料仍在累積",
        ),
        (
            "年度成就",
            "、".join(v["name"] for v in data["achievements"] if v["unlocked"])
            or "下一個里程碑正在前方",
        ),
        ("年度總結", data["analysis"]["narrative"]),
    ]
    data["chapters"] = [{"title": title, "text": text} for title, text in chapters]
    data["provisional"] = year == timezone.localdate().year
    # Current year is a live preview. Completed years are immutable snapshots.
    if persist and not data["provisional"]:
        snapshot, _ = PeriodicRecap.objects.get_or_create(
            period=key, defaults={"snapshot": data}
        )
        return snapshot.snapshot
    return data


def export_data():
    return {
        "version": 1,
        "timezone": str(timezone.get_current_timezone()),
        "events": list(AnalyticsEvent.objects.values()),
        "sessions": list(WatchSession.objects.values()),
        "daily": list(VideoDailyStat.objects.values()),
        "recaps": list(PeriodicRecap.objects.values()),
        "achievements": list(AchievementRecord.objects.values()),
    }


@transaction.atomic
def clear_data():
    config, _ = AnalyticsSettings.objects.get_or_create(pk=1)
    config = AnalyticsSettings.objects.select_for_update().get(pk=1)
    for model in (
        AnalyticsEvent,
        WatchSession,
        VideoDailyStat,
        PeriodicRecap,
        AchievementRecord,
    ):
        model.objects.all().delete()
    config.generation += 1
    config.enabled = False
    config.save()


def prune_events():
    config, _ = AnalyticsSettings.objects.get_or_create(pk=1)
    return AnalyticsEvent.objects.filter(
        received_at__lt=timezone.now() - timedelta(days=config.raw_retention_days)
    ).delete()[0]


@transaction.atomic
def maintain_analytics():
    AnalyticsSettings.objects.get_or_create(pk=1)
    AnalyticsSettings.objects.select_for_update().get(pk=1)
    first = VideoDailyStat.objects.order_by("day").values_list("day", flat=True).first()
    if first:
        stats = overview(first, timezone.localdate())
        for achievement in stats["achievements"]:
            if achievement["unlocked"]:
                AchievementRecord.objects.get_or_create(key=achievement["key"])
    return prune_events()


@transaction.atomic
def create_highlights(start, end):
    from .resource_collections import add_collection_item, create_collection

    segments = overview(start, end)["segments"]
    if not segments:
        raise ValueError("此期間尚無熱門區間")
    created = create_collection(
        name=f"觀看精華 {start}～{end} {timezone.now():%H%M%S%f}",
        description="依實際區間播放紀錄建立，由觀看洞察確認儲存。",
    )
    for segment in segments:
        add_collection_item(
            created["id"],
            segment["target"],
            clip_start=segment["start"],
            clip_end=segment["end"],
        )
    return created

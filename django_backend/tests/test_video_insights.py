"""Run: uv run pytest tests/test_video_insights.py -v; no external services."""

from datetime import timedelta
from uuid import uuid4

import pytest
from django.utils import timezone
from nassav.analytics_models import (
    AnalyticsEvent,
    AnalyticsSettings,
    PeriodicRecap,
    VideoDailyStat,
    WatchSession,
)
from nassav.analytics_service import (
    clear_data,
    ingest,
    maintain_analytics,
    overview,
    recap,
)
from rest_framework.test import APIClient

pytestmark = pytest.mark.django_db


def event(target="INS-001", **kwargs):
    return {
        "id": str(uuid4()),
        "session": str(uuid4()),
        "target": target,
        "at": timezone.now().timestamp() * 1000,
        "kind": "HEARTBEAT",
        "payload": {"start": 0, "end": 10, "elapsed": 10, "rate": 1},
        **kwargs,
    }


def test_ingestion_dedup_and_distinct_metrics(
    resource_factory, actor_factory, genre_factory
):
    item = resource_factory(avid="INS-001", duration=100, watch_count=40)
    item.actors.add(actor_factory(name="Actor"))
    item.genres.add(genre_factory(name="Tag"))
    sample = event()
    assert ingest([sample], 0)["accepted"] == 1
    assert ingest([sample], 0)["duplicates"] == 1
    ingest(
        [
            event(payload={"start": 0, "end": 10, "elapsed": 5, "rate": 2}),
            event(kind="SEEK", payload={"skipped": 50}),
            event(kind="PAUSE", payload={}),
        ],
        0,
    )
    today = timezone.localdate()
    result = overview(today - timedelta(days=1), today)
    summary = result["summary"]
    assert summary["watch_seconds"] == pytest.approx(15)
    assert summary["content_seconds"] == 20
    assert summary["replay_seconds"] == 10
    assert summary["skipped_seconds"] == 50
    assert summary["videos"] == 1
    assert result["videos"][0]["coverage"] == 0.1
    assert result["people"][0]["seconds"] == 15
    assert result["tags"][0]["name"] == "Tag"
    assert result["analysis"]["personalities"] == []
    item.refresh_from_db()
    assert item.watch_count == 40


def test_batch_rolls_back_and_validates_malicious_shapes(resource_factory):
    resource_factory(avid="INS-001")
    for bad in [
        event(kind=[]),
        event(payload={"start": 0, "end": 300, "elapsed": 2}),
        event(payload={"start": 0, "end": float("nan"), "elapsed": 2}),
        event(kind="FAVORITE"),
        event(target="missing"),
    ]:
        with pytest.raises(ValueError):
            ingest([event(), bad], 0)
    assert AnalyticsEvent.objects.count() == 0
    assert VideoDailyStat.objects.count() == 0
    assert WatchSession.objects.count() == 0


def test_session_target_immutable(resource_factory):
    resource_factory(avid="INS-001")
    resource_factory(avid="INS-002")
    original = event()
    ingest([original], 0)
    with pytest.raises(ValueError):
        ingest([event(target="INS-002", session=original["session"])], 0)
    assert AnalyticsEvent.objects.count() == 1


def test_pause_clear_and_generation_cannot_restore_old_queues(
    api_client, resource_factory
):
    item = resource_factory(avid="INS-001", watch_count=7, is_favorite=True)
    ingest([event()], 0)
    paused = api_client.patch(
        "/nassav/api/insights/settings", {"enabled": False}, format="json"
    )
    assert paused.status_code == 200
    assert ingest([event()], 0)["accepted"] == 0
    assert api_client.delete("/nassav/api/insights/data").status_code == 200
    enabled = api_client.patch(
        "/nassav/api/insights/settings", {"enabled": True}, format="json"
    ).json()["data"]
    assert ingest([event()], 0)["accepted"] == 0
    assert ingest([event()], enabled["generation"])["accepted"] == 1
    item.refresh_from_db()
    assert item.watch_count == 7 and item.is_favorite


def test_xvideo_and_highlight_collection(api_client):
    from nassav.models import ResourceCollectionItem, XVideo

    item = XVideo.objects.create(
        relative_path="local.mp4", title="X local", duration=60
    )
    ingest([event(target=f"x:{item.pk}"), event(target=f"x:{item.pk}")], 0)
    result = api_client.post("/nassav/api/insights/highlights", {}, format="json")
    assert result.status_code == 201
    assert ResourceCollectionItem.objects.filter(
        x_video=item, clip_start=0, clip_end=5
    ).exists()
    assert api_client.get("/nassav/api/insights/data").json()["daily"]


def test_recap_snapshot_is_immutable_and_clear_removes_it():
    year = timezone.localdate().year - 1
    VideoDailyStat.objects.create(
        day=f"{year}-06-01",
        target="deleted",
        seconds=600,
        content_seconds=600,
        ranges=[[0, 600]],
        metadata={"title": "Historical", "duration": 1000},
    )
    original = recap(year)
    assert len(original["chapters"]) == 20
    assert original["summary"]["watch_seconds"] == 600
    VideoDailyStat.objects.filter(target="deleted").update(seconds=1200)
    assert recap(year)["summary"]["watch_seconds"] == 600
    assert recap(timezone.localdate().year)["provisional"]
    assert PeriodicRecap.objects.count() == 1
    clear_data()
    assert not PeriodicRecap.objects.exists()


def test_retention_preserves_aggregates_and_requires_authenticated_operator(
    resource_factory,
):
    resource_factory(avid="INS-001")
    ingest([event()], 0)
    AnalyticsEvent.objects.update(received_at=timezone.now() - timedelta(days=100))
    assert maintain_analytics() == 1
    assert VideoDailyStat.objects.exists()
    assert not AnalyticsEvent.objects.exists()
    anonymous = APIClient()
    for path in ["settings", "overview", "data"]:
        assert anonymous.get(f"/nassav/api/insights/{path}").status_code == 401
    assert (
        anonymous.post("/nassav/api/insights/events", {}, format="json").status_code
        == 401
    )


def test_settings_reject_zero_weights_and_out_of_range_dates(api_client):
    from nassav.analytics_service import DEFAULT_WEIGHTS

    response = api_client.patch(
        "/nassav/api/insights/settings",
        {"weights": {key: 0 for key in DEFAULT_WEIGHTS}},
        format="json",
    )
    assert response.status_code == 400
    assert api_client.get("/nassav/api/insights/overview?start=bad").status_code == 400
    assert (
        api_client.get(
            "/nassav/api/insights/overview?start=2026-12-01&end=2026-01-01"
        ).status_code
        == 400
    )
    assert AnalyticsSettings.objects.get(pk=1).weights == {}


def test_midnight_samples_split_daily_totals(resource_factory):
    resource_factory(avid="INS-001", duration=100)
    midnight = timezone.localtime().replace(hour=0, minute=0, second=5, microsecond=0)
    if midnight > timezone.now():
        midnight -= timedelta(days=1)
    ingest([event(at=midnight.timestamp() * 1000)], 0)
    rows = list(VideoDailyStat.objects.order_by("day"))
    assert len(rows) == 2
    assert rows[0].seconds == pytest.approx(5)
    assert rows[1].seconds == pytest.approx(5)
    assert rows[0].ranges == [[0, 5]]
    assert rows[1].ranges == [[5, 10]]


def test_recap_get_does_not_save_and_old_queued_samples_are_rejected(
    api_client, resource_factory
):
    resource_factory(avid="INS-001")
    year = timezone.localdate().year - 1
    assert api_client.get(f"/nassav/api/insights/recap/{year}").status_code == 200
    assert not PeriodicRecap.objects.exists()
    response = api_client.post(
        "/nassav/api/insights/events",
        {
            "generation": 0,
            "events": [
                event(at=(timezone.now() - timedelta(days=8)).timestamp() * 1000)
            ],
        },
        format="json",
    )
    assert response.status_code == 400

import time

import pytest


@pytest.mark.django_db
def test_newer_progress_wins_and_stale_sample_is_ignored(api_client, resource_factory):
    resource = resource_factory(avid="SYNC-001", file_exists=True, duration=3600)
    now_ms = int(time.time() * 1000)

    newer = api_client.patch(
        "/nassav/api/resource/SYNC-001/status",
        {"playback_position_seconds": 900, "client_updated_at": now_ms},
        format="json",
    )
    assert newer.status_code == 200
    assert newer.json()["data"]["stale"] is False

    older = api_client.patch(
        "/nassav/api/resource/SYNC-001/status",
        {
            "playback_position_seconds": 300,
            "increment_watch_count": True,
            "client_updated_at": now_ms - 10_000,
        },
        format="json",
    )
    assert older.status_code == 200
    data = older.json()["data"]
    assert data["stale"] is True
    assert data["playback_position_seconds"] == 900
    assert data["watch_count"] == 1

    resource.refresh_from_db()
    assert resource.playback_position_seconds == 900


@pytest.mark.django_db
def test_progress_without_client_timestamp_still_saves(api_client, resource_factory):
    resource_factory(avid="SYNC-002", file_exists=True, duration=3600)
    response = api_client.patch(
        "/nassav/api/resource/SYNC-002/status",
        {"playback_position_seconds": 42},
        format="json",
    )
    assert response.status_code == 200
    assert response.json()["data"]["playback_position_seconds"] == 42


@pytest.mark.django_db
def test_progress_requires_login(resource_factory):
    from rest_framework.test import APIClient

    resource_factory(avid="SYNC-003", file_exists=True, duration=3600)
    anon = APIClient()
    assert anon.patch(
        "/nassav/api/resource/SYNC-003/status",
        {"playback_position_seconds": 1},
        format="json",
    ).status_code in (401, 403)
    assert anon.get("/nassav/api/downloads/SYNC-003/stream").status_code in (401, 403)

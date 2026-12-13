import pytest


@pytest.mark.django_db
def test_playback_progress_update_and_metadata(api_client, resource_factory):
    resource = resource_factory(avid="PLAY-001", file_exists=True, duration=3600)

    response = api_client.patch(
        "/nassav/api/resource/PLAY-001/status",
        {"playback_position_seconds": 125, "increment_watch_count": True},
        format="json",
    )
    assert response.status_code == 200
    data = response.json()["data"]
    assert data["playback_position_seconds"] == 125
    assert data["watch_count"] == 1
    assert data["last_watched_at"] is not None
    assert data["watched"] is True

    resource.refresh_from_db()
    assert resource.playback_position_seconds == 125
    assert resource.watch_count == 1

    meta = api_client.get("/nassav/api/resource/metadata", {"avid": "PLAY-001"})
    assert meta.status_code == 200
    payload = meta.json()["data"]
    assert payload["playback_position_seconds"] == 125
    assert payload["watch_count"] == 1


@pytest.mark.django_db
def test_playback_near_end_clears_position_and_marks_watched(
    api_client, resource_factory
):
    resource_factory(avid="PLAY-002", file_exists=True, duration=100)

    response = api_client.patch(
        "/nassav/api/resource/PLAY-002/status",
        {"playback_position_seconds": 95},
        format="json",
    )
    assert response.status_code == 200
    data = response.json()["data"]
    assert data["playback_position_seconds"] == 0
    assert data["watched"] is True


@pytest.mark.django_db
def test_reset_playback_position(api_client, resource_factory):
    resource_factory(
        avid="PLAY-003",
        playback_position_seconds=500,
        watch_count=2,
    )

    response = api_client.patch(
        "/nassav/api/resource/PLAY-003/status",
        {"reset_playback_position": True},
        format="json",
    )
    assert response.status_code == 200
    assert response.json()["data"]["playback_position_seconds"] == 0

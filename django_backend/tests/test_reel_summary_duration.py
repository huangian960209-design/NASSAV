"""Library reels must know their seek target before loading video metadata."""

import pytest


@pytest.mark.django_db
def test_downloaded_resource_list_includes_duration(api_client, resource_factory):
    resource_factory(avid="REEL-DURATION", duration=7200, file_exists=True)
    response = api_client.get("/nassav/api/resources", {"file_exists": "true"})
    assert response.status_code == 200
    video = next(
        row for row in response.json()["data"] if row["avid"] == "REEL-DURATION"
    )
    assert video["duration"] == 7200


@pytest.mark.django_db
def test_unknown_duration_remains_nullable(api_client, resource_factory):
    resource_factory(avid="REEL-UNKNOWN", duration=None, file_exists=True)
    response = api_client.get("/nassav/api/resources", {"file_exists": "true"})
    video = next(
        row for row in response.json()["data"] if row["avid"] == "REEL-UNKNOWN"
    )
    assert video["duration"] is None

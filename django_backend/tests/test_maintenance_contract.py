"""Regressions found while auditing desktop contracts."""

import pytest


@pytest.mark.django_db
def test_unrated_and_invalid_publisher_filters(api_client, resource_factory):
    resource_factory(avid="CHECK-001", rating=0)
    resource_factory(avid="CHECK-002", rating=4)
    response = api_client.get("/nassav/api/resources", {"has_rating": "false"})
    assert [row["avid"] for row in response.json()["data"]] == ["CHECK-001"]
    response = api_client.get("/nassav/api/resources", {"publisher": "invalid"})
    assert response.status_code == 200
    assert response.json()["data"] == []


@pytest.mark.django_db
def test_progress_changes_metadata_etag_and_invalid_input_is_atomic(
    api_client, resource_factory
):
    resource = resource_factory(avid="CHECK-003", duration=3600, region="日本")
    before = api_client.get("/nassav/api/resource/metadata", {"avid": resource.avid})
    rejected = api_client.patch(
        f"/nassav/api/resource/{resource.avid}/status",
        {"region": "Changed", "playback_position_seconds": "inf"},
        format="json",
    )
    assert rejected.status_code == 400
    resource.refresh_from_db()
    assert resource.region == "日本"
    response = api_client.patch(
        f"/nassav/api/resource/{resource.avid}/status",
        {"playback_position_seconds": 200},
        format="json",
    )
    assert response.status_code == 200
    after = api_client.get("/nassav/api/resource/metadata", {"avid": resource.avid})
    assert after["ETag"] != '"0"'
    assert after["ETag"] != before["ETag"]
    listed = api_client.get("/nassav/api/resources", {"search": resource.avid})
    assert listed.json()["data"][0]["playback_position_seconds"] == 200

import pytest

from nassav.models import AVResource


@pytest.mark.django_db
def test_resource_status_rating_and_note(api_client, resource_factory):
    resource = resource_factory(avid="RATE-001")

    response = api_client.patch(
        "/nassav/api/resource/RATE-001/status",
        {"rating": 3, "user_note": "精彩片段 [12:34] 與 1:05:10"},
        format="json",
    )
    assert response.status_code == 200
    payload = response.json()["data"]
    assert payload["rating"] == 3
    assert "[12:34]" in payload["user_note"]

    resource.refresh_from_db()
    assert resource.rating == 3
    assert resource.user_note.startswith("精彩片段")


@pytest.mark.django_db
def test_resource_status_updates_translated_title(api_client, resource_factory):
    resource_factory(avid="TITLE-001", translated_title="舊標題")
    response = api_client.patch(
        "/nassav/api/resource/TITLE-001/status",
        {"translated_title": "手動修改後的標題"},
        format="json",
    )
    assert response.status_code == 200
    payload = response.json()["data"]
    assert payload["translated_title"] == "手動修改後的標題"
    assert payload["translation_status"] == "completed"

    resource = AVResource.objects.get(avid="TITLE-001")
    assert resource.translated_title == "手動修改後的標題"


@pytest.mark.django_db
def test_resource_status_rejects_invalid_rating(api_client, resource_factory):
    resource_factory(avid="RATE-002")
    response = api_client.patch(
        "/nassav/api/resource/RATE-002/status",
        {"rating": 5},
        format="json",
    )
    assert response.status_code == 400


@pytest.mark.django_db
def test_resources_filter_by_rating_and_search_note(api_client, resource_factory):
    resource_factory(avid="RATE-A", rating=4, user_note="memo alpha")
    resource_factory(avid="RATE-B", rating=0, user_note="memo beta")

    rated = api_client.get("/nassav/api/resources", {"has_rating": "true"})
    assert rated.status_code == 200
    avids = {item["avid"] for item in rated.json()["data"]}
    assert avids == {"RATE-A"}

    search = api_client.get("/nassav/api/resources", {"search": "alpha"})
    assert search.status_code == 200
    assert [item["avid"] for item in search.json()["data"]] == ["RATE-A"]

    sorted_resp = api_client.get(
        "/nassav/api/resources",
        {"sort_by": "rating", "order": "desc"},
    )
    assert sorted_resp.status_code == 200
    data = sorted_resp.json()["data"]
    assert data[0]["avid"] == "RATE-A"
    assert data[0]["rating"] == 4


@pytest.mark.django_db
def test_resource_status_sets_and_clears_region(api_client, resource_factory):
    resource = resource_factory(avid="REGION-001")

    response = api_client.patch(
        "/nassav/api/resource/REGION-001/status",
        {"region": "  日本  "},
        format="json",
    )
    assert response.status_code == 200
    assert response.json()["data"]["region"] == "日本"

    resource.refresh_from_db()
    assert resource.region == "日本"

    cleared = api_client.patch(
        "/nassav/api/resource/REGION-001/status",
        {"region": "   "},
        format="json",
    )
    assert cleared.status_code == 200
    assert cleared.json()["data"]["region"] == ""
    resource.refresh_from_db()
    assert resource.region == ""


@pytest.mark.django_db
def test_resource_status_rejects_invalid_region(api_client, resource_factory):
    resource_factory(avid="REGION-002")
    too_long = api_client.patch(
        "/nassav/api/resource/REGION-002/status",
        {"region": "日" * 65},
        format="json",
    )
    assert too_long.status_code == 400

    wrong_type = api_client.patch(
        "/nassav/api/resource/REGION-002/status",
        {"region": 1},
        format="json",
    )
    assert wrong_type.status_code == 400


@pytest.mark.django_db
def test_metadata_includes_rating_and_note(api_client, resource_factory):
    resource_factory(
        avid="RATE-M",
        rating=2,
        user_note="note [0:45]",
        region="韓國",
    )
    response = api_client.get("/nassav/api/resource/metadata", {"avid": "RATE-M"})
    assert response.status_code == 200
    metadata = response.json()["data"]
    assert metadata["rating"] == 2
    assert metadata["user_note"] == "note [0:45]"
    assert metadata["region"] == "韓國"

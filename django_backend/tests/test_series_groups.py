import pytest

from nassav.series_groups import series_key_id


@pytest.mark.django_db
def test_series_list(api_client, resource_factory):
    name = "測試系列 A"
    resource_factory(avid="SER-001", metadata={"series": name})
    resource_factory(avid="SER-002", metadata={"series": name})
    resource_factory(avid="SER-003", metadata={"series": "其他系列"})

    response = api_client.get("/nassav/api/series")
    assert response.status_code == 200
    body = response.json()
    rows = {item["name"]: item for item in body["data"]}
    assert rows[name]["resource_count"] == 2
    assert rows[name]["id"] == series_key_id(name)


@pytest.mark.django_db
def test_resources_filter_by_series(api_client, resource_factory):
    name = "篩選系列"
    a = resource_factory(avid="SER-A", metadata={"series": name})
    resource_factory(avid="SER-B", metadata={"series": "別的系列"})
    series_id = series_key_id(name)

    response = api_client.get("/nassav/api/resources", {"series": series_id})
    assert response.status_code == 200
    avids = {item["avid"] for item in response.json()["data"]}
    assert avids == {a.avid}


@pytest.mark.django_db
def test_series_list_filter_by_id(api_client, resource_factory):
    name = "單一系列"
    resource_factory(avid="SER-X", metadata={"series": name})
    series_id = series_key_id(name)

    response = api_client.get("/nassav/api/series", {"id": series_id})
    assert response.status_code == 200
    data = response.json()["data"]
    assert len(data) == 1
    assert data[0]["name"] == name

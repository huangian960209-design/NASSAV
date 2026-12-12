import pytest


@pytest.mark.django_db
def test_resource_related_sections(
    api_client, resource_factory, actor_factory, genre_factory
):
    from nassav.models import Publisher

    actor_a = actor_factory(name="演員甲")
    actor_b = actor_factory(name="演員乙")
    genre_a = genre_factory(name="類別A")
    genre_b = genre_factory(name="類別B")
    publisher = Publisher.objects.create(name="發行商X")

    anchor = resource_factory(
        avid="REL-001",
        metadata={"series": "測試系列"},
        release_date="2024-01-01",
    )
    anchor.actors.add(actor_a, actor_b)
    anchor.genres.add(genre_a, genre_b)
    anchor.publishers.add(publisher)

    resource_factory(
        avid="REL-002",
        metadata={"series": "測試系列"},
        release_date="2024-02-01",
        file_exists=True,
    )
    actor_peer = resource_factory(avid="REL-003", release_date="2024-03-01")
    actor_peer.actors.add(actor_a)

    publisher_peer = resource_factory(avid="REL-004", release_date="2024-04-01")
    publisher_peer.publishers.add(publisher)

    genre_peer = resource_factory(avid="REL-005", release_date="2024-05-01")
    genre_peer.genres.add(genre_a, genre_b)

    resource_factory(avid="REL-999", metadata={"series": "其他系列"})

    response = api_client.get("/nassav/api/resource/REL-001/related", {"limit": 6})
    assert response.status_code == 200
    body = response.json()
    assert body["code"] == 200

    data = body["data"]
    assert data["avid"] == "REL-001"
    section_ids = [section["id"] for section in data["sections"]]
    assert section_ids == ["series", "actor", "publisher", "genre"]

    all_avids = [
        item["avid"] for section in data["sections"] for item in section["items"]
    ]
    assert "REL-001" not in all_avids
    assert "REL-999" not in all_avids
    assert "REL-002" in all_avids
    assert "REL-003" in all_avids
    assert "REL-004" in all_avids
    assert "REL-005" in all_avids

    series_items = next(
        section for section in data["sections"] if section["id"] == "series"
    )["items"]
    assert series_items[0]["avid"] == "REL-002"
    assert series_items[0]["has_video"] is True


@pytest.mark.django_db
def test_resource_related_not_found(api_client):
    response = api_client.get("/nassav/api/resource/NO-SUCH/related")
    assert response.status_code == 404

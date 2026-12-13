import pytest


@pytest.fixture
def publisher_factory(db):
    from nassav.models import Publisher

    def _create(**kwargs):
        defaults = {"name": "測試發行商"}
        defaults.update(kwargs)
        return Publisher.objects.create(**defaults)

    return _create


@pytest.mark.django_db
def test_publishers_list(api_client, publisher_factory, resource_factory):
    publisher = publisher_factory(name="S1 NO.1 STYLE")
    resource = resource_factory(avid="PUB-001")
    resource.publishers.add(publisher)

    response = api_client.get("/nassav/api/publishers")
    assert response.status_code == 200
    data = response.json()["data"]
    assert any(
        item["name"] == "S1 NO.1 STYLE" and item["resource_count"] == 1 for item in data
    )


@pytest.mark.django_db
def test_resources_filter_by_publisher(api_client, publisher_factory, resource_factory):
    publisher = publisher_factory(name="Moodyz")
    a = resource_factory(avid="PUB-A")
    b = resource_factory(avid="PUB-B")
    a.publishers.add(publisher)

    response = api_client.get("/nassav/api/resources", {"publisher": publisher.id})
    assert response.status_code == 200
    avids = {item["avid"] for item in response.json()["data"]}
    assert avids == {"PUB-A"}


@pytest.mark.django_db
def test_persistence_associates_label(db):
    from nassav.models import AVResource, Publisher
    from nassav.resource_persistence import DjangoResourcePersistence
    from nassav.scraper import AVDownloadInfo

    persistence = DjangoResourcePersistence()
    info = AVDownloadInfo(avid="LAB-001")
    persistence.save(
        "LAB-001",
        info,
        source_inst=None,
        scraped_data={
            "title": "t",
            "label": "新發行商",
            "actors": [],
            "genres": [],
        },
    )
    assert Publisher.objects.filter(name="新發行商").exists()
    resource = AVResource.objects.get(avid="LAB-001")
    assert list(resource.publishers.values_list("name", flat=True)) == ["新發行商"]

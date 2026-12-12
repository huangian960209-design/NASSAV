import pytest

from nassav.models import AVResource


@pytest.mark.django_db
def test_status_updates_production_fields(
    api_client, resource_factory, actor_factory, genre_factory
):
    resource = resource_factory(
        avid="PROD-001",
        metadata={
            "director": "舊導演",
            "series": "舊系列",
            "studio": "舊商",
            "label": "舊發行",
        },
    )
    resource.actors.add(actor_factory(name="舊演員"))
    resource.genres.add(genre_factory(name="舊類別"))

    response = api_client.patch(
        "/nassav/api/resource/PROD-001/status",
        {
            "actors": "小花のん、新演員",
            "genres": ["中出", "巨乳"],
            "director": "木村浩之",
            "studio": "マドンナ",
            "label": "Madonna",
            "series": "新系列",
        },
        format="json",
    )
    assert response.status_code == 200
    payload = response.json()["data"]
    assert payload["series"] == "新系列"
    assert payload["director"] == "木村浩之"
    assert payload["studio"] == "マドンナ"
    assert payload["label"] == "Madonna"
    assert set(payload["actors"]) == {"小花のん", "新演員"}
    assert set(payload["genres"]) == {"中出", "巨乳"}

    resource.refresh_from_db()
    assert resource.metadata["user_production"]["series"] == "新系列"
    assert set(resource.actors.values_list("name", flat=True)) == {"小花のん", "新演員"}
    assert list(resource.publishers.values_list("name", flat=True)) == ["Madonna"]
    assert set(resource.genres.values_list("name", flat=True)) == {"中出", "巨乳"}

    metadata = api_client.get("/nassav/api/resource/metadata", {"avid": "PROD-001"})
    assert metadata.status_code == 200
    assert metadata.json()["data"]["series"] == "新系列"
    assert set(metadata.json()["data"]["actors"]) == {"小花のん", "新演員"}


@pytest.mark.django_db
def test_status_clears_production_field_without_touching_others(
    api_client, resource_factory, actor_factory
):
    resource = resource_factory(
        avid="PROD-002",
        metadata={"series": "保留系列", "director": "要清除"},
    )
    resource.actors.add(actor_factory(name="保留演員"))

    response = api_client.patch(
        "/nassav/api/resource/PROD-002/status",
        {"director": ""},
        format="json",
    )
    assert response.status_code == 200
    assert response.json()["data"]["director"] == ""
    assert response.json()["data"]["series"] == "保留系列"
    assert response.json()["data"]["actors"] == ["保留演員"]

    resource.refresh_from_db()
    assert resource.metadata["series"] == "保留系列"
    assert resource.actors.filter(name="保留演員").exists()


@pytest.mark.django_db
def test_status_rejects_invalid_production_names(api_client, resource_factory):
    resource_factory(avid="PROD-003")
    response = api_client.patch(
        "/nassav/api/resource/PROD-003/status",
        {"genres": ["x" * 101]},
        format="json",
    )
    assert response.status_code == 400

    response = api_client.patch(
        "/nassav/api/resource/PROD-003/status",
        {"actors": 1},
        format="json",
    )
    assert response.status_code == 400


@pytest.mark.django_db
def test_metadata_refresh_keeps_manual_production_fields(api_client):
    from nassav.resource_persistence import DjangoResourcePersistence
    from nassav.scraper import AVDownloadInfo

    persistence = DjangoResourcePersistence()
    info = AVDownloadInfo(avid="KEEP-001")
    persistence.save(
        "KEEP-001",
        info,
        source_inst=None,
        scraped_data={
            "title": "t",
            "series": "刮削系列",
            "director": "刮削導演",
            "studio": "刮削商",
            "label": "刮削發行",
            "actors": ["刮削演員"],
            "genres": ["刮削類別"],
        },
    )
    response = api_client.patch(
        "/nassav/api/resource/KEEP-001/status",
        {"series": "手動系列", "actors": ["手動演員"]},
        format="json",
    )
    assert response.status_code == 200

    persistence.save(
        "KEEP-001",
        info,
        source_inst=None,
        scraped_data={
            "title": "t2",
            "series": "新刮削系列",
            "director": "新導演",
            "studio": "新商",
            "label": "新發行",
            "actors": ["新刮削演員"],
            "genres": ["新類別"],
        },
    )

    resource = AVResource.objects.get(avid="KEEP-001")
    assert resource.metadata["series"] == "手動系列"
    assert resource.metadata["director"] == "新導演"
    assert resource.metadata["user_production"]["actors"] == ["手動演員"]
    assert set(resource.actors.values_list("name", flat=True)) == {"手動演員"}
    assert "新發行" in set(resource.publishers.values_list("name", flat=True))
    assert "新類別" in set(resource.genres.values_list("name", flat=True))


@pytest.mark.django_db
def test_region_column_has_database_default():
    from django.db import connection

    if connection.vendor != "sqlite":
        return
    with connection.cursor() as cursor:
        cursor.execute("PRAGMA table_info(nassav_avresource)")
        columns = {row[1]: row[4] for row in cursor.fetchall()}
    assert columns["region"] == "''"


@pytest.mark.django_db
def test_original_work_url_requires_genre_and_survives_refresh(
    api_client, resource_factory, genre_factory
):
    from nassav.resource_persistence import DjangoResourcePersistence
    from nassav.scraper import AVDownloadInfo

    resource = resource_factory(avid="MANGA-001")
    resource.genres.add(genre_factory(name="原作コラボ"))

    missing_genre = api_client.patch(
        "/nassav/api/resource/MANGA-001/status",
        {"genres": ["巨乳"], "original_work_url": "https://example.com/manga"},
        format="json",
    )
    assert missing_genre.status_code == 400

    invalid = api_client.patch(
        "/nassav/api/resource/MANGA-001/status",
        {"original_work_url": "javascript:alert(1)"},
        format="json",
    )
    assert invalid.status_code == 400

    saved = api_client.patch(
        "/nassav/api/resource/MANGA-001/status",
        {"original_work_url": "https://example.com/manga/1"},
        format="json",
    )
    assert saved.status_code == 200
    assert saved.json()["data"]["original_work_url"] == "https://example.com/manga/1"
    assert "原作コラボ" in saved.json()["data"]["genres"]

    resource.refresh_from_db()
    assert (
        resource.metadata["user_production"]["original_work_url"]
        == "https://example.com/manga/1"
    )

    metadata = api_client.get("/nassav/api/resource/metadata", {"avid": "MANGA-001"})
    assert metadata.json()["data"]["original_work_url"] == "https://example.com/manga/1"

    persistence = DjangoResourcePersistence()
    info = AVDownloadInfo(avid="MANGA-001")
    persistence.save(
        "MANGA-001",
        info,
        source_inst=None,
        scraped_data={
            "title": "t",
            "director": "新導演",
            "genres": ["原作コラボ", "巨乳"],
        },
    )
    resource.refresh_from_db()
    assert resource.metadata["original_work_url"] == "https://example.com/manga/1"
    assert resource.metadata["director"] == "新導演"

    cleared = api_client.patch(
        "/nassav/api/resource/MANGA-001/status",
        {"genres": ["巨乳"]},
        format="json",
    )
    assert cleared.status_code == 200
    assert cleared.json()["data"]["original_work_url"] == ""
    resource.refresh_from_db()
    assert resource.metadata["original_work_url"] == ""
    assert resource.metadata["user_production"]["original_work_url"] == ""


@pytest.mark.django_db
def test_rescrape_keeps_existing_duration_when_scrape_has_none(resource_factory):
    from nassav.resource_persistence import DjangoResourcePersistence
    from nassav.scraper import AVDownloadInfo

    resource = resource_factory(avid="DUR-001", duration=5400, file_exists=True)
    DjangoResourcePersistence().save(
        "DUR-001",
        AVDownloadInfo(avid="DUR-001"),
        source_inst=None,
        scraped_data={"title": "t"},
    )
    resource.refresh_from_db()
    assert resource.duration == 5400

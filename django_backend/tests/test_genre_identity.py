"""Script normalization must preserve category IDs and resource navigation."""

import pytest
from django.core.management import call_command

from nassav.genre_identity import traditional_genre, resolve_genre
from nassav.models import Genre
from nassav.resource_persistence import DjangoResourcePersistence
from nassav.resource_production import apply_user_production
from nassav.source.missav_metadata import parse_missav_metadata


def test_parser_normalizes_only_genres():
    html = """<div class="text-secondary"><span>類別:</span>
    <a href="/cn/tags/a">单体作品</a><a href="/cn/tags/b">單體作品</a>
    <a href="/cn/tags/c">业馀</a><a href="/cn/tags/d">4K</a></div>
    <div class="text-secondary"><span>演員:</span>
    <a href="/cn/actresses/a">测试名字</a></div>"""
    parsed = parse_missav_metadata(html)
    assert parsed["genres"] == ["單體作品", "業餘", "4K"]
    assert parsed["actors"] == ["测试名字"]
    assert traditional_genre("原作コラボ") == "原作コラボ"
    assert traditional_genre("飲み会・合コン") == "飲み会・合コン"
    assert traditional_genre("痴女") == "痴女"
    assert traditional_genre("观点看法") == "觀點看法"


@pytest.mark.django_db
def test_ingest_and_manual_edit_reuse_traditional_ids(genre_factory, resource_factory):
    genre = genre_factory(name="單體作品")
    resource = resource_factory(avid="SCRIPT-001")
    DjangoResourcePersistence()._associate_genres(resource, ["单体作品", "單體作品"])
    apply_user_production(resource, {"genres": ["单体作品"]})
    assert list(resource.genres.all()) == [genre]
    assert Genre.objects.count() == 1
    assert resolve_genre("长期").name == "長期"
    legacy = genre_factory(name="黑发")
    assert resolve_genre("黑髮").pk == legacy.pk


@pytest.mark.django_db
def test_repair_is_scoped_idempotent_and_dry_run_is_read_only(
    genre_factory, resource_factory
):
    canonical = genre_factory(name="多人運動")
    duplicate = genre_factory(name="多人运动")
    resource = resource_factory(
        avid="SCRIPT-002", metadata={"genres": ["多人运动"]}, user_note="keep"
    )
    resource.genres.add(duplicate)
    other = resource_factory(avid="SCRIPT-003")
    other.genres.add(duplicate)
    count = Genre.objects.count()
    call_command("normalize_genre_links", avid=[resource.avid], apply=False)
    assert Genre.objects.count() == count
    assert list(resource.genres.all()) == [duplicate]
    call_command("normalize_genre_links", avid=[resource.avid], apply=True)
    call_command("normalize_genre_links", avid=[resource.avid], apply=True)
    resource.refresh_from_db()
    assert list(resource.genres.all()) == [canonical]
    assert resource.metadata["genres"] == [canonical.name]
    assert resource.user_note == "keep"
    assert list(other.genres.all()) == [duplicate]


@pytest.mark.django_db
def test_simplified_search_leads_to_existing_category_and_resource(
    api_client, genre_factory, resource_factory
):
    genre = genre_factory(name="業餘")
    resource = resource_factory(avid="SCRIPT-004")
    resource.genres.add(genre)
    response = api_client.get("/nassav/api/genres", {"search": "业馀", "page_size": 1})
    target = response.json()["data"][0]
    assert target["id"] == genre.pk
    response = api_client.get("/nassav/api/resources", {"genre": target["id"]})
    assert [row["avid"] for row in response.json()["data"]] == [resource.avid]

from pathlib import Path

import pytest

from nassav.source.MissAV import MissAV


@pytest.fixture
def missav_listing_html() -> str:
    fixture_path = Path(__file__).parent / "fixtures" / "missav_search_listing.html"
    return fixture_path.read_text(encoding="utf-8")


def test_missav_parse_listing_results(missav_listing_html):
    missav = MissAV()
    items = missav._parse_listing_results(missav_listing_html)

    assert len(items) == 1
    assert items[0]["avid"] == "SSIS-960"
    assert items[0]["source"] == "MissAV"
    assert items[0]["cover_url"].endswith("cover-t.jpg")
    assert items[0]["metrics"]["duration"] == "2:08:22"
    assert "ssis-960" in items[0]["detail_url"]


class _FakeMissAVSource:
    def get_source_name(self):
        return "MissAV"

    def get_actress_videos(
        self, actress_slug, page=1, force_refresh=False, listing_url=""
    ):
        _ = (page, force_refresh, listing_url)
        return [
            {
                "avid": "MVA-001",
                "title": f"Actress {actress_slug}",
                "detail_url": "https://missav.ai/cn/mva-001",
                "cover_url": "https://img/mva-001.jpg",
                "source": "MissAV",
                "metrics": {"duration": "1:00:00"},
            }
        ]

    def search(self, keyword, page=1, force_refresh=False):
        _ = (page, force_refresh)
        return [
            {
                "avid": "MVA-002",
                "title": f"Search {keyword}",
                "detail_url": "https://missav.ai/cn/mva-002",
                "cover_url": "https://img/mva-002.jpg",
                "source": "MissAV",
                "metrics": {},
            }
        ]

    def get_tag_videos(self, tag_slug, page=1, force_refresh=False, listing_url=""):
        _ = (page, force_refresh, listing_url)
        return [
            {
                "avid": "MVA-003",
                "title": f"Tag {tag_slug}",
                "detail_url": "https://missav.ai/cn/mva-003",
                "cover_url": "https://img/mva-003.jpg",
                "source": "MissAV",
                "metrics": {},
            }
        ]


@pytest.mark.django_db
def test_external_search_service_missav_actor_mapping(
    actor_factory, monkeypatch, settings
):
    from nassav.external_search import external_search_service
    from nassav.models import ActorSourceMapping

    actor = actor_factory(name="Julia")
    ActorSourceMapping.objects.create(
        actor=actor,
        source_name="missav",
        source_actor_slug="JULIA",
    )

    fake_source = _FakeMissAVSource()
    monkeypatch.setattr(
        "nassav.external_search.source_manager.sources",
        {"MissAV": fake_source},
    )
    monkeypatch.setattr(settings, "EXTERNAL_SEARCH_CACHE_ENABLED", False, raising=False)
    monkeypatch.setattr(settings, "EXTERNAL_SEARCH_FETCH_PAGES", 1, raising=False)

    result = external_search_service.search_actor_detail(
        actor_id=actor.id,
        source_name="missav",
        page=1,
        page_size=20,
        ordering="-views",
    )

    assert result.meta["implemented"] is True
    assert "missav" in result.meta.get("supported_sources", [])
    assert result.items[0]["avid"] == "MVA-001"
    assert result.items[0]["source"] == "MissAV"

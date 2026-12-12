"""Offline MissAV detail metadata and persistence regression tests."""

from unittest.mock import Mock

import pytest

from nassav.models import AVResource
from nassav.resource_service import ResourceService
from nassav.scraper import AVDownloadInfo
from nassav.source.MissAV import MissAV
from nassav.source.missav_metadata import parse_missav_metadata

DETAIL = """
<nav><a href="/cn/genres/VR">Navigation only</a></nav>
<div class="text-secondary"><span>发行日期:</span>
<time datetime="2026-11-30T00:00:00+08:00">2026-11-30</time></div>
<div class="text-secondary"><span>类型:</span>
<a href="/dm1/cn/genres/sample">Sample category</a></div>
<div class="text-secondary"><span>标籤:</span>
<a href="/cn/tags/sample">Sample category</a>
<a href="/cn/tags/another">Another tag</a></div>
<div class="text-secondary"><span>发行商:</span>
<a href="/cn/makers/maker">Sample studio</a></div>
<div class="text-secondary"><span>标籤:</span>
<a href="/cn/labels/label">Sample label</a></div>
<div class="text-secondary"><span>系列:</span>
<a href="/cn/series/series">Sample series</a></div>
"""


def test_detail_rows_exclude_navigation_and_distinguish_tags_from_label():
    assert parse_missav_metadata(DETAIL) == {
        "release_date": "2026-11-30",
        "genres": ["Sample category", "Another tag"],
        "studio": "Sample studio",
        "label": "Sample label",
        "series": "Sample series",
    }


def test_missing_fields_are_not_inferred():
    assert parse_missav_metadata("<h1>FC2-PPV-1234567</h1>") == {}


@pytest.mark.django_db
@pytest.mark.parametrize("primary", [None, {"studio": "Primary studio"}])
def test_source_supplement_fills_missing_metadata_after_scraper_failure(primary):
    service = ResourceService(Mock(), Mock(), Mock())
    service._scrape_metadata = Mock(
        return_value=(primary, "Javbus" if primary else None)
    )
    result = service._save_all_resources(
        "TEST-991",
        AVDownloadInfo(avid="TEST-991", source_title="Source title"),
        MissAV(),
        DETAIL,
        scrape=True,
        download_cover=False,
        submit_translate=False,
    )
    resource = AVResource.objects.get(avid="TEST-991")
    assert result["scraped"]
    assert set(resource.genres.values_list("name", flat=True)) == {
        "Sample category",
        "Another tag",
    }
    assert list(resource.publishers.values_list("name", flat=True)) == ["Sample label"]
    assert resource.metadata["studio"] == (primary or {}).get("studio", "Sample studio")
    assert resource.release_date == "2026-11-30"


@pytest.mark.django_db
def test_partial_supplement_preserves_existing_metadata_and_manual_overrides():
    from nassav.resource_persistence import DjangoResourcePersistence

    resource = AVResource.objects.create(
        avid="TEST-992",
        original_title="Keep original title",
        duration=5400,
        metadata={"studio": "Keep studio", "user_production": {"label": "My label"}},
    )
    DjangoResourcePersistence().save(
        "TEST-992",
        AVDownloadInfo(avid="TEST-992"),
        MissAV(),
        {"genres": ["Sample category"], "label": "Source label"},
    )
    resource.refresh_from_db()
    assert resource.original_title == "Keep original title"
    assert resource.duration == 5400
    assert resource.metadata["studio"] == "Keep studio"
    assert resource.metadata["label"] == "My label"
    assert list(resource.publishers.values_list("name", flat=True)) == ["My label"]


@pytest.mark.django_db
def test_backfill_only_fills_missing_fields_and_is_idempotent(settings, tmp_path):
    from django.core.management import call_command
    from nassav.models import Genre

    settings.COVER_DIR = tmp_path
    resource = AVResource.objects.create(
        avid="TEST-993",
        source="MissAV",
        translation_status="completed",
        metadata={"studio": "Existing studio", "user_production": {"label": ""}},
    )
    (tmp_path / "TEST-993.html").write_text(DETAIL, encoding="utf-8")
    call_command("backfill_missav_metadata", avid=["TEST-993"])
    resource.refresh_from_db()
    assert resource.metadata["studio"] == "Existing studio"
    assert not resource.genres.exists()
    for _ in range(2):
        call_command("backfill_missav_metadata", avid=["TEST-993"], apply=True)
    resource.refresh_from_db()
    assert resource.metadata["studio"] == "Existing studio"
    assert not resource.publishers.exists()
    assert resource.translation_status == "completed"
    assert resource.genres.count() == 2
    assert Genre.objects.count() == 2

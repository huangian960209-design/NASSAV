"""
手機劇院已下載直向清單的分頁定位。

運行方法：
    uv run pytest tests/test_downloaded_reel_anchor.py -v
"""

import pytest
from django.utils import timezone
from nassav.services import list_resources


def _downloaded(resource_factory, avid, *, days_ago=None, saved_at=None):
    if saved_at is None and days_ago is not None:
        saved_at = timezone.now() - timezone.timedelta(days=days_ago)
    return resource_factory(
        avid=avid,
        original_title=avid,
        file_exists=True,
        video_saved_at=saved_at,
    )


@pytest.mark.django_db
def test_anchor_in_middle_page(resource_factory):
    """第三新的影片落在 page_size=2 的第二頁開頭。"""
    _downloaded(resource_factory, "REEL-A", days_ago=1)
    _downloaded(resource_factory, "REEL-B", days_ago=2)
    _downloaded(resource_factory, "REEL-C", days_ago=3)
    _downloaded(resource_factory, "REEL-D", days_ago=4)
    _downloaded(resource_factory, "REEL-E", days_ago=5)

    objects, pagination = list_resources({"anchor_avid": "reel-c", "page_size": 2})

    assert [obj.avid for obj in objects] == ["REEL-C", "REEL-D"]
    assert pagination["page"] == 2
    assert pagination["pages"] == 3
    assert pagination["total"] == 5
    assert pagination["anchor_found"] is True
    assert pagination["anchor_index"] == 0
    assert pagination["anchor_offset"] == 2


@pytest.mark.django_db
def test_anchor_is_first_item(resource_factory):
    _downloaded(resource_factory, "REEL-A", days_ago=1)
    _downloaded(resource_factory, "REEL-B", days_ago=2)

    objects, pagination = list_resources(
        {"downloaded_feed": "true", "anchor_avid": "REEL-A", "page_size": 20}
    )

    assert objects[0].avid == "REEL-A"
    assert pagination["page"] == 1
    assert pagination["anchor_found"] is True
    assert pagination["anchor_index"] == 0
    assert pagination["anchor_offset"] == 0


@pytest.mark.django_db
def test_anchor_missing_returns_first_page(resource_factory):
    _downloaded(resource_factory, "REEL-A", days_ago=1)
    resource_factory(
        avid="REEL-PENDING",
        original_title="未下載",
        file_exists=False,
        video_saved_at=None,
    )

    objects, pagination = list_resources(
        {"anchor_avid": "REEL-PENDING", "page_size": 20}
    )

    assert [obj.avid for obj in objects] == ["REEL-A"]
    assert pagination["page"] == 1
    assert pagination["anchor_found"] is False
    assert pagination["anchor_index"] is None
    assert pagination["anchor_offset"] is None


@pytest.mark.django_db
def test_null_saved_at_sorts_last_and_avid_breaks_ties(resource_factory):
    same_time = timezone.now() - timezone.timedelta(days=1)
    _downloaded(resource_factory, "REEL-B", saved_at=same_time)
    _downloaded(resource_factory, "REEL-A", saved_at=same_time)
    _downloaded(resource_factory, "REEL-Z", saved_at=None)
    _downloaded(resource_factory, "REEL-Y", saved_at=None)

    objects, pagination = list_resources({"downloaded_feed": "true", "page_size": 10})

    assert [obj.avid for obj in objects] == ["REEL-A", "REEL-B", "REEL-Y", "REEL-Z"]
    assert pagination["total"] == 4


@pytest.mark.django_db
def test_explicit_page_keeps_requested_page(resource_factory):
    _downloaded(resource_factory, "REEL-A", days_ago=1)
    _downloaded(resource_factory, "REEL-B", days_ago=2)
    _downloaded(resource_factory, "REEL-C", days_ago=3)

    objects, pagination = list_resources(
        {
            "downloaded_feed": "true",
            "anchor_avid": "REEL-A",
            "page": 2,
            "page_size": 1,
        }
    )

    assert [obj.avid for obj in objects] == ["REEL-B"]
    assert pagination["page"] == 2
    assert pagination["anchor_found"] is True
    assert pagination["anchor_index"] is None
    assert pagination["anchor_offset"] == 0

"""Source validation and permanent upstream media errors."""

from unittest.mock import Mock, patch

import pytest

from nassav.page_fetching import PageFetchService
from nassav.source.MissAV import MissAV
from nassav.source.SourceManager import SourceManager


def test_detail_metadata_attribute_order_and_code_boundaries():
    source = MissAV(page_fetcher=PageFetchService(None))
    html = """<meta content='CHECK-001 Sample' property='og:title'>
    <script>source='https://cdn.test/id/video.m3u8';</script>"""
    assert source._is_detail_page_html(html, "CHECK-001")
    assert not source._is_detail_page_html(html, "CHECK-00")


def test_cdn_disabled_media_is_reported_without_credential_retry():
    source = MissAV(page_fetcher=PageFetchService(None))
    response = Mock(status_code=403, content=b"<Error><Code>UserDisable</Code></Error>")
    with patch("nassav.source.MissAV.requests.get", return_value=response) as get:
        assert (
            source._get_highest_quality_m3u8("https://cdn.test/id/master.m3u8") is None
        )
    assert get.call_count == 1
    assert source.last_error_code == 410


@pytest.mark.django_db
def test_manager_preserves_media_error_after_valid_page(monkeypatch):
    manager = SourceManager()
    source = Mock()
    source.get_source_name.return_value = "MissAV"
    source.get_html.return_value = "valid page"

    def failed_parse(html):
        source.last_error_code = 410
        return None

    source.parse_html.side_effect = failed_parse
    manager.sources = {"MissAV": source}
    monkeypatch.setattr(manager, "refresh_source_cookie", lambda name: "")
    monkeypatch.setattr("time.sleep", lambda _: None)
    result = manager.get_info_from_source("CHECK-001", "MissAV")
    assert result[3] == {"MissAV": 410}
    result = manager.get_info_from_any_source("CHECK-001")
    assert result[3] == {"MissAV": 410}

"""Desktop editor/group and download transport contracts."""

from unittest.mock import Mock

import pytest

from nassav.m3u8downloader.MissAVHLS import MissAVHLS
from nassav.services import VideoDownloadService


@pytest.mark.django_db
def test_region_options_are_scoped_and_updates_are_atomic(api_client, resource_factory):
    resource = resource_factory(avid="DESK-001", rating=1, region="Japan")
    resource_factory(avid="DESK-002", region="Korea")
    response = api_client.patch(
        "/nassav/api/resource/DESK-001/status",
        {"region": "Changed", "rating": 9},
        format="json",
    )
    assert response.status_code == 400
    resource.refresh_from_db()
    assert resource.region == "Japan"
    assert resource.rating == 1
    response = api_client.get("/nassav/api/resources/regions", {"search": "DESK-001"})
    assert response.status_code == 200
    assert response.json()["data"]["regions"] == ["Japan"]


def test_missav_transport_preserves_origin_but_not_page_cookie(
    monkeypatch, settings, tmp_path
):
    settings.CLOUDFLARE_CONFIG = {
        "Cookie": "private-page-cookie",
        "UserAgent": "Profile UA",
    }
    calls = []
    monkeypatch.setattr(
        "nassav.m3u8downloader.MissAVHLS.download_media",
        lambda *args, **kwargs: calls.append((args, kwargs)),
    )
    assert MissAVHLS(proxy="http://download.test:8080").download(
        "https://c.surrit.com/id/video.m3u8",
        tmp_path,
        "DESK-003",
        "https://missav.ai/",
        "Default UA",
    )
    headers = calls[0][0][2]
    assert headers == {
        "Referer": "https://missav.ai/",
        "Origin": "https://missav.ai",
        "User-Agent": "Profile UA",
    }
    assert calls[0][1]["proxies"]["https"] == "http://download.test:8080"


def test_download_service_selects_transport_by_source(settings, tmp_path):
    settings.VIDEO_DIR = tmp_path
    generic = Mock(proxy=None)
    missav = Mock()
    service = VideoDownloadService(Mock(), generic, missav_downloader=missav)
    assert service._download_m3u8(
        "https://cdn.test/video.m3u8", "DESK-004", "missav.ai", source_name="MissAV"
    )
    missav.download.assert_called_once()
    generic.download.assert_not_called()
    assert service._download_m3u8(
        "https://cdn.test/video.m3u8", "DESK-005", "jable.tv", source_name="Jable"
    )
    generic.download.assert_called_once()


def test_generic_downloader_tolerates_non_utf8_tool_output(monkeypatch, tmp_path):
    import subprocess
    import sys
    from nassav.m3u8downloader.N_m3u8DL_RE import N_m3u8DL_RE

    popen = subprocess.Popen
    monkeypatch.setattr(
        subprocess,
        "Popen",
        lambda _cmd, **kwargs: popen(
            [
                sys.executable,
                "-c",
                "import sys; sys.stdout.buffer.write(bytes([191])+b' 50% 1MB/s\\n')",
            ],
            **kwargs,
        ),
    )
    (tmp_path / "DESK-006.mp4").write_bytes(b"output")
    progress = []
    assert N_m3u8DL_RE().download(
        "https://cdn.test/test.m3u8",
        tmp_path,
        "DESK-006",
        "https://site.test/",
        "UA",
        progress_callback=lambda *args: progress.append(args),
    )
    assert progress[0][0] == 50.0


def test_missav_403_refreshes_stream_once(monkeypatch):
    from nassav.resource_service import resource_service
    from nassav.scraper import AVDownloadInfo

    class Denied(Exception):
        response = Mock(status_code=403)

    stale = AVDownloadInfo(source="MissAV", m3u8="https://surrit.com/old.m3u8")
    fresh = AVDownloadInfo(source="MissAV", m3u8="https://c.surrit.com/new.m3u8")
    monkeypatch.setattr(
        resource_service, "load_cached_metadata", Mock(side_effect=[stale, fresh])
    )
    refresh = Mock()
    monkeypatch.setattr(resource_service, "refresh_resource", refresh)
    service = VideoDownloadService(Mock(), Mock(proxy=None), missav_downloader=Mock())
    service._download_m3u8 = Mock(side_effect=[Denied(), True])
    assert service.download_video("DESK-007")
    assert service._download_m3u8.call_count == 2
    assert service._download_m3u8.call_args.args[0] == fresh.m3u8
    refresh.assert_called_once_with("DESK-007", scrape=False, download_cover=False)

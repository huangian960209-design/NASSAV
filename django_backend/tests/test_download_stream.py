from types import SimpleNamespace

from asgiref.sync import async_to_sync
from django.test import override_settings
from django.urls import resolve
from nassav.download_stream import DownloadStreamView, library_video_path


def test_library_range_playback(tmp_path):
    (tmp_path / "TEST-001.mp4").write_bytes(b"0123456789")
    with override_settings(VIDEO_DIR=str(tmp_path)):
        response = DownloadStreamView().get(
            SimpleNamespace(headers={"Range": "bytes=2-5"}), "TEST-001"
        )
        assert response.status_code == 206
        assert response["Content-Range"] == "bytes 2-5/10"

        async def read_body():
            return b"".join([chunk async for chunk in response.streaming_content])

        assert response.is_async
        assert async_to_sync(read_body)() == b"2345"
        assert library_video_path("../TEST-001") is None
        missing = DownloadStreamView().get(SimpleNamespace(headers={}), "MISSING")
        assert missing.status_code == 404


def test_library_stream_routes():
    assert (
        resolve("/nassav/api/downloads/TEST-001/stream").url_name == "downloads-stream"
    )
    assert (
        resolve("/nassav/api/downloads/TEST-001/lookahead").url_name
        == "downloads-lookahead"
    )

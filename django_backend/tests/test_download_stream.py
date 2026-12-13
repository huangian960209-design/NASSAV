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


def _minimal_mp4_with_duration(timescale: int, raw_duration: int) -> bytes:
    import struct

    # version 0 mvhd: 4 bytes version/flags + 4 creation + 4 modification + 4 timescale + 4 duration = 20 bytes
    mvhd_body = struct.pack(
        ">4sIIII", b"\x00\x00\x00\x00", 0, 0, timescale, raw_duration
    )
    mvhd_box = struct.pack(">I4s", 8 + len(mvhd_body), b"mvhd") + mvhd_body
    moov_box = struct.pack(">I4s", 8 + len(mvhd_box), b"moov") + mvhd_box
    ftyp_box = struct.pack(">I4s", 16, b"ftyp") + b"isom\x00\x00\x02\x00"
    return ftyp_box + moov_box


def test_video_duration_prefers_mp4_header_over_db(tmp_path, db):
    from nassav.models import AVResource
    from nassav.video_lookahead import mp4_duration_seconds, video_duration_seconds

    AVResource.objects.create(avid="URE-107", duration=8880)
    mp4 = tmp_path / "URE-107.mp4"
    mp4.write_bytes(_minimal_mp4_with_duration(1000, 4047093))

    assert mp4_duration_seconds(mp4) == 4047
    assert video_duration_seconds("URE-107", path=mp4) == 4047
    with override_settings(VIDEO_DIR=str(tmp_path)):
        assert video_duration_seconds("URE-107") == 4047

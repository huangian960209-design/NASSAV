from pathlib import Path

from nassav.video_file_deletion import delete_avid_video_file, unlink_video_file
from nassav.video_stream_registry import open_registered_video_file


def test_unlink_video_file_removes_existing(tmp_path):
    target = tmp_path / "TST-001.mp4"
    target.write_bytes(b"video")
    unlink_video_file(target)
    assert not target.exists()


def test_delete_avid_video_file_returns_size(tmp_path):
    (tmp_path / "ABC-123.mp4").write_bytes(b"12345")
    size = delete_avid_video_file(tmp_path, "abc-123")
    assert size == 5
    assert not (tmp_path / "ABC-123.mp4").exists()


def test_delete_avid_video_file_missing_returns_none(tmp_path):
    assert delete_avid_video_file(tmp_path, "NO-FILE") is None


def test_delete_closes_active_backend_video_stream(tmp_path):
    target = tmp_path / "PLAYING.mp4"
    target.write_bytes(b"playing")
    video_file = open_registered_video_file(target)

    unlink_video_file(target)

    assert video_file.closed
    assert not target.exists()


def test_unlink_video_file_retries_when_busy(tmp_path, monkeypatch):
    target = tmp_path / "BUSY.mp4"
    target.write_bytes(b"x")
    attempts = {"count": 0}
    real_unlink = Path.unlink

    def fake_unlink(self):
        if self != target:
            return real_unlink(self)
        attempts["count"] += 1
        if attempts["count"] < 3:
            exc = OSError(13, "Permission denied", str(self))
            exc.winerror = 32
            raise exc
        return real_unlink(self)

    monkeypatch.setattr(Path, "unlink", fake_unlink)
    monkeypatch.setattr("nassav.video_file_deletion.time.sleep", lambda _seconds: None)

    unlink_video_file(target, attempts=5, initial_delay=0.01)
    assert not target.exists()
    assert attempts["count"] == 3


def test_delete_closes_non_mp4_stream(tmp_path):
    target = tmp_path / "PLAYING.webm"
    target.write_bytes(b"video")
    handle = open_registered_video_file(target)
    unlink_video_file(target)
    assert handle.closed
    assert not target.exists()


def test_deletion_interrupts_actual_async_playback(tmp_path):
    import asyncio

    from nassav.xvideo.views import XVideoStreamView

    target = tmp_path / "PLAYING.mp4"
    target.write_bytes(b"12345678")

    async def run():
        view = XVideoStreamView()
        view.chunk_size = 2
        stream = view._iter_file(target, 0, 8)
        assert await anext(stream) == b"12"
        unlink_video_file(target)
        assert not target.exists()
        assert [chunk async for chunk in stream] == []

    asyncio.run(run())

"""X 影片庫掃描、串流與播放進度。"""

import asyncio
from types import SimpleNamespace

import pytest
from django.utils import timezone
from nassav.models import XCreator, XVideo
from nassav.xvideo.sidecar import TweetSidecar, parse_tweet_html, render_tweet_html


@pytest.mark.parametrize(
    ("content", "expected"),
    [
        ("【超かわいい】 https://t.co/AZ3MKjTBuq", "【超かわいい】"),
        ("文字 https://x.com/author/status/123?s=20", "文字"),
        ("官網 https://example.com", "官網 https://example.com"),
        ("https://t.co/abc123", ""),
    ],
)
def test_sidecar_separates_post_links_from_content(content, expected):
    sidecar = TweetSidecar(
        video_relative="clip.mp4", screen_name="author", tweet_id="123"
    )
    html = render_tweet_html(sidecar).replace("（此推文沒有文字內容）", content)
    parsed = parse_tweet_html(html)
    assert parsed is not None
    assert parsed.content == expected
    rendered = render_tweet_html(parsed)
    assert 'href="https://x.com/author/status/123"' in rendered


def _body(response) -> bytes:
    if response.is_async:

        async def read():
            return b"".join([chunk async for chunk in response.streaming_content])

        return asyncio.run(read())
    return b"".join(response.streaming_content)


def test_xvideo_large_range_is_lazy_async_and_closes_after_cancel(
    tmp_path, monkeypatch
):
    from pathlib import Path

    from nassav.xvideo.views import XVideoStreamView

    path = tmp_path / "large.mp4"
    with path.open("wb") as file:
        file.truncate(100 * 1024 * 1024)
    opened, reads, closed = [], [], []
    original_open = Path.open

    class TrackedFile:
        def __init__(self, handle):
            self.handle = handle

        def seek(self, offset):
            return self.handle.seek(offset)

        def read(self, size):
            reads.append(size)
            return self.handle.read(size)

        def close(self):
            self.handle.close()
            closed.append(True)

    def open_file(target, *args, **kwargs):
        handle = original_open(target, *args, **kwargs)
        if target == path:
            opened.append(True)
            return TrackedFile(handle)
        return handle

    monkeypatch.setattr(Path, "open", open_file)
    response = XVideoStreamView().stream_file(
        SimpleNamespace(headers={"Range": "bytes=0-"}), path
    )
    assert response.is_async
    assert not opened

    async def first_chunk():
        iterator = response.streaming_content
        chunk = await anext(iterator)
        assert len(chunk) == 256 * 1024
        await iterator.aclose()

    asyncio.run(first_chunk())
    assert reads == [256 * 1024]
    assert closed == [True]


@pytest.fixture
def xvideo_dir(tmp_path, settings, monkeypatch):
    settings.XVIDEO_DIR = tmp_path
    settings.XVIDEO_COVER_DIR = tmp_path / "covers"
    settings.XVIDEO_META_DIR = tmp_path / "meta"
    settings.XVIDEO_AVATAR_DIR = tmp_path / "avatars"
    monkeypatch.setattr(
        "nassav.xvideo.scan.probe_duration_seconds",
        lambda path: 1000,
    )
    return tmp_path


def _video(directory, relative: str, payload: bytes = b"0123456789abcdef"):
    path = directory / relative
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(payload)
    return path


def _extension_html(
    meta, video_relative: str, *, creator: str, screen: str, content: str, thumb: str
):
    path = meta / video_relative
    html = path.with_suffix(".html")
    html.parent.mkdir(parents=True, exist_ok=True)
    html.write_text(
        "<!doctype html><html><body>"
        f"<h1>{creator}</h1><p>發文者：@{screen}</p><dl>"
        f"<dt>使用者 ID</dt><dd>99</dd>"
        "<dt>發布時間（UTC）</dt><dd>2026-11-24T04:23:51.000Z</dd>"
        "<dt>推文 ID</dt><dd>2125082949439861142</dd>"
        f"<dt>對應影片</dt><dd>{video_relative}</dd></dl>"
        f"<article>{content}</article>"
        f'<figure><img src="{thumb}" alt="影片縮圖"></figure>'
        "</body></html>",
        encoding="utf-8",
    )
    return html


@pytest.mark.django_db
def test_scan_reads_extension_html_and_keeps_manual_edits(api_client, xvideo_dir):
    meta = xvideo_dir / "meta"
    _video(xvideo_dir, "alice/clip.mp4")
    _extension_html(
        meta,
        "alice/clip.mp4",
        creator="展示名",
        screen="alice",
        content="完整內容 https://t.co/AZ3MKjTBuq",
        thumb="clip.jpg",
    )
    (meta / "alice" / "clip.jpg").write_bytes(b"cover")
    _video(xvideo_dir, "root.mp4", b"root-video")
    (xvideo_dir / "empty.mp4").write_bytes(b"")
    _video(xvideo_dir, "partial.mp4.part", b"temp")

    scanned = api_client.post("/nassav/api/xvideos/scan")
    assert scanned.status_code == 200
    summary = scanned.json()["data"]
    assert summary["created"] == 2
    assert summary["skipped"] == 2

    items = api_client.get("/nassav/api/xvideos").json()["data"]
    clip = next(item for item in items if item["relative_path"] == "alice/clip.mp4")
    root = next(item for item in items if item["relative_path"] == "root.mp4")
    assert clip["title"] == "完整內容"
    assert clip["creators"][0]["name"] == "展示名"
    assert clip["has_cover"] is True
    assert clip["duration"] == 1000
    assert root["creators"] == []
    assert root["title"] == ""

    cover = api_client.get(f"/nassav/api/xvideos/{clip['id']}/cover")
    assert cover.status_code == 200
    assert _body(cover) == b"cover"

    updated = api_client.patch(
        f"/nassav/api/xvideos/{clip['id']}",
        {"title": "手動標題", "tags": ["夜拍", "夜拍"]},
        format="json",
    )
    assert updated.status_code == 200
    assert updated.json()["data"]["tags"][0]["name"] == "夜拍"

    _video(xvideo_dir, "alice/clip.mp4", b"0123456789abcdefXXXX")
    rescanned = api_client.post("/nassav/api/xvideos/scan")
    assert rescanned.json()["data"]["updated"] == 2
    body = api_client.get(f"/nassav/api/xvideos/{clip['id']}").json()["data"]
    assert body["title"] == "手動標題"
    assert [tag["name"] for tag in body["tags"]] == ["夜拍"]
    assert body["creators"][0]["name"] == "展示名"

    (xvideo_dir / "alice" / "clip.mp4").unlink()
    missing = api_client.post("/nassav/api/xvideos/scan")
    assert missing.json()["data"]["missing"] == 1
    kept = api_client.get(f"/nassav/api/xvideos/{clip['id']}").json()["data"]
    assert kept["file_exists"] is False
    assert kept["title"] == "手動標題"

    cleared = api_client.patch(
        f"/nassav/api/xvideos/{root['id']}",
        {"title": ""},
        format="json",
    )
    assert cleared.status_code == 200
    _video(xvideo_dir, "root.mp4", b"0123456789abcdefYYYY")
    api_client.post("/nassav/api/xvideos/scan")
    again = api_client.get(f"/nassav/api/xvideos/{root['id']}").json()["data"]
    assert again["title"] == ""


@pytest.mark.django_db
def test_scan_moves_legacy_frame_cover_into_extension_sidecar(api_client, xvideo_dir):
    relative = "diegodelagente-2109214321469526461-01.mp4"
    _video(xvideo_dir, relative)
    cover = xvideo_dir / "covers" / "7.jpg"
    cover.parent.mkdir(parents=True, exist_ok=True)
    cover.write_bytes(b"frame-jpeg")
    creator = XCreator.objects.create(name="反差小妈")
    video = XVideo.objects.create(
        relative_path=relative,
        title="舊的內文",
        title_customized=True,
        creators_customized=True,
        cover_filename="7.jpg",
        cover_source="frame",
        scanned_at=timezone.now(),
    )
    video.creators.add(creator)

    scanned = api_client.post("/nassav/api/xvideos/scan")
    assert scanned.status_code == 200
    body = api_client.get(f"/nassav/api/xvideos/{video.id}").json()["data"]
    assert body["title"] == "舊的內文"
    assert body["creators"][0]["name"] == "反差小妈"
    assert body["has_cover"] is True
    assert (
        _body(api_client.get(f"/nassav/api/xvideos/{video.id}/cover")) == b"frame-jpeg"
    )
    assert not cover.exists()
    sidecar = xvideo_dir / "meta" / relative.replace(".mp4", ".jpg")
    html = xvideo_dir / "meta" / relative.replace(".mp4", ".html")
    assert sidecar.read_bytes() == b"frame-jpeg"
    assert "舊的內文" in html.read_text(encoding="utf-8")
    assert "@diegodelagente" in html.read_text(encoding="utf-8")
    assert "反差小妈" in html.read_text(encoding="utf-8")

    html.write_text(
        html.read_text(encoding="utf-8").replace("舊的內文", "下載器內容"),
        encoding="utf-8",
    )
    api_client.post("/nassav/api/xvideos/scan")
    refreshed = api_client.get(f"/nassav/api/xvideos/{video.id}").json()["data"]
    assert refreshed["title"] == "下載器內容"


@pytest.mark.django_db
def test_existing_extension_html_replaces_frame_era_text(api_client, xvideo_dir):
    relative = "Mysteri10496671-2125082949439861142-01.mp4"
    _video(xvideo_dir, relative)
    _extension_html(
        xvideo_dir / "meta",
        relative,
        creator="Mysterious man",
        screen="Mysteri10496671",
        content="下載器內文",
        thumb="Mysteri10496671-2125082949439861142-01.jpg",
    )
    (xvideo_dir / "meta" / "Mysteri10496671-2125082949439861142-01.jpg").write_bytes(
        b"real"
    )
    (xvideo_dir / "covers").mkdir()
    (xvideo_dir / "covers" / "3.jpg").write_bytes(b"old-frame")
    video = XVideo.objects.create(
        relative_path=relative,
        title="手打短句",
        title_customized=True,
        creators_customized=True,
        cover_filename="3.jpg",
        cover_source="frame",
        scanned_at=timezone.now(),
    )

    api_client.post("/nassav/api/xvideos/scan")
    body = api_client.get(f"/nassav/api/xvideos/{video.id}").json()["data"]
    assert body["title"] == "下載器內文"
    assert body["creators"][0]["name"] == "Mysterious man"
    assert _body(api_client.get(f"/nassav/api/xvideos/{video.id}/cover")) == b"real"
    assert not (xvideo_dir / "covers" / "3.jpg").exists()


@pytest.mark.django_db
def test_stream_range_and_playback_progress(api_client, xvideo_dir):
    payload = b"0123456789abcdef"
    _video(xvideo_dir, "root.mp4", payload)
    api_client.post("/nassav/api/xvideos/scan")
    video_id = api_client.get("/nassav/api/xvideos").json()["data"][0]["id"]

    ranged = api_client.get(
        f"/nassav/api/xvideos/{video_id}/stream",
        HTTP_RANGE="bytes=0-3",
    )
    assert ranged.status_code == 206
    assert ranged["Content-Range"] == f"bytes 0-3/{len(payload)}"
    assert _body(ranged) == payload[:4]

    progress = api_client.post(
        f"/nassav/api/xvideos/{video_id}/progress",
        {"playback_position_seconds": 30, "increment_watch_count": True},
        format="json",
    )
    assert progress.status_code == 200
    data = progress.json()["data"]
    assert data["playback_position_seconds"] == 30
    assert data["watch_count"] == 1
    assert data["stale"] is False


@pytest.mark.django_db
def test_clearing_cover_is_not_replaced_by_thumbnail(api_client, xvideo_dir):
    meta = xvideo_dir / "meta"
    _video(xvideo_dir, "plain.mp4")
    _extension_html(
        meta,
        "plain.mp4",
        creator="某人",
        screen="plain",
        content="有縮圖",
        thumb="plain.jpg",
    )
    (meta / "plain.jpg").write_bytes(b"thumb")

    scanned = api_client.post("/nassav/api/xvideos/scan")
    assert scanned.status_code == 200
    video_id = api_client.get("/nassav/api/xvideos").json()["data"][0]["id"]
    assert _body(api_client.get(f"/nassav/api/xvideos/{video_id}/cover")) == b"thumb"

    removed = api_client.delete(f"/nassav/api/xvideos/{video_id}/cover")
    assert removed.status_code == 200
    assert removed.json()["data"]["has_cover"] is False
    api_client.post("/nassav/api/xvideos/scan")
    kept = api_client.get(f"/nassav/api/xvideos/{video_id}").json()["data"]
    assert kept["has_cover"] is False
    assert (meta / "plain.jpg").read_bytes() == b"thumb"


@pytest.mark.django_db
def test_xvideo_delete_removes_file_and_record(api_client, tmp_path, settings):
    settings.XVIDEO_DIR = tmp_path / "videos"
    settings.XVIDEO_COVER_DIR = tmp_path / "covers"
    settings.XVIDEO_DIR.mkdir()
    path = settings.XVIDEO_DIR / "delete.mp4"
    path.write_bytes(b"test video")
    video = XVideo.objects.create(relative_path="delete.mp4")
    response = api_client.delete(f"/nassav/api/xvideos/{video.pk}")
    assert response.status_code == 200
    assert not path.exists()
    assert not XVideo.objects.filter(pk=video.pk).exists()


@pytest.mark.django_db
def test_xvideo_delete_busy_file_preserves_record(
    api_client, tmp_path, settings, monkeypatch
):
    settings.XVIDEO_DIR = tmp_path
    path = tmp_path / "busy.mp4"
    path.write_bytes(b"test video")
    video = XVideo.objects.create(relative_path="busy.mp4")

    def fail(*args, **kwargs):
        raise PermissionError("busy")

    monkeypatch.setattr("nassav.video_file_deletion.unlink_video_file", fail)
    response = api_client.delete(f"/nassav/api/xvideos/{video.pk}")
    assert response.status_code == 409
    assert path.exists()
    assert XVideo.objects.filter(pk=video.pk).exists()

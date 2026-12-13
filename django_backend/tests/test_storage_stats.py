#!/usr/bin/env python
"""Tests for storage stats API and helpers."""

import pytest


@pytest.mark.django_db
def test_storage_stats_overview_and_videos(api_client, tmp_path, settings):
    resource_root = tmp_path / "resource"
    video_dir = resource_root / "video"
    cover_dir = resource_root / "cover"
    video_dir.mkdir(parents=True)
    cover_dir.mkdir(parents=True)

    settings.RESOURCE_DIR = resource_root
    settings.VIDEO_DIR = video_dir
    settings.XVIDEO_DIR = resource_root / "xvideo"
    settings.XVIDEO_DIR.mkdir()
    (settings.XVIDEO_DIR / "tweet.mp4").write_bytes(b"x" * 4096)
    settings.COVER_DIR = cover_dir
    settings.AVATAR_DIR = resource_root / "avatar"
    settings.RECOMMENDATION_COVER_DIR = resource_root / "recommendation_cover"
    settings.AVATAR_DIR.mkdir(parents=True, exist_ok=True)
    settings.RECOMMENDATION_COVER_DIR.mkdir(parents=True, exist_ok=True)
    settings.VIDEO_HOST_DIR = "/host/videos"
    settings.CONFIG = {**settings.CONFIG, "FilePathPrefix": "file://"}

    big = video_dir / "BIG-001.mp4"
    small = video_dir / "SML-002.mp4"
    big.write_bytes(b"x" * 2048)
    small.write_bytes(b"y" * 512)
    (cover_dir / "BIG-001.jpg").write_bytes(b"z" * 100)

    resp = api_client.get("/nassav/api/storage/stats", {"page": 1, "page_size": 10})
    assert resp.status_code == 200
    body = resp.json()
    assert body["code"] == 200

    overview = body["data"]["overview"]
    assert overview["video_file_count"] == 2
    assert overview["video_total_bytes"] == 2560
    assert overview["xvideo_total_bytes"] == 4096
    assert overview["xvideo_file_count"] == 1
    assert overview["other_total_bytes"] == 100
    assert overview["total_bytes"] == 2560 + 4096 + 100
    assert overview["resource_root"] == str(resource_root.resolve())

    videos = body["data"]["videos"]
    assert videos["total"] == 2
    assert videos["items"][0]["avid"] == "BIG-001"
    assert videos["items"][0]["size_bytes"] == 2048
    assert videos["items"][0]["path"] == "file:///host/videos/BIG-001.mp4"


@pytest.mark.django_db
def test_storage_stats_sort_name(api_client, tmp_path, settings):
    video_dir = tmp_path / "video"
    video_dir.mkdir(parents=True)
    settings.RESOURCE_DIR = tmp_path
    settings.VIDEO_DIR = video_dir
    settings.COVER_DIR = tmp_path / "cover"
    settings.AVATAR_DIR = tmp_path / "avatar"
    settings.RECOMMENDATION_COVER_DIR = tmp_path / "recommendation_cover"
    for d in (
        settings.COVER_DIR,
        settings.AVATAR_DIR,
        settings.RECOMMENDATION_COVER_DIR,
    ):
        d.mkdir(parents=True, exist_ok=True)

    (video_dir / "ZZZ-1.mp4").write_bytes(b"a")
    (video_dir / "AAA-2.mp4").write_bytes(b"b")

    resp = api_client.get(
        "/nassav/api/storage/stats",
        {"sort": "name_asc", "page_size": 10},
    )
    items = resp.json()["data"]["videos"]["items"]
    assert [row["avid"] for row in items] == ["AAA-2", "ZZZ-1"]

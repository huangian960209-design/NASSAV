#!/usr/bin/env python
"""Tests for video storage path API and helpers."""

import pytest
from nassav.storage_paths import category_display_path


@pytest.mark.django_db
def test_category_display_path_uses_host_dir(settings, tmp_path):
    video_dir = tmp_path / "internal-video"
    video_dir.mkdir()
    settings.VIDEO_DIR = video_dir
    settings.VIDEO_HOST_DIR = "E:/NASSAV/video"

    assert category_display_path("video", video_dir) == "E:/NASSAV/video"
    assert category_display_path("cover", tmp_path / "cover") == str(
        (tmp_path / "cover").resolve()
    )


@pytest.mark.django_db
def test_storage_stats_overview_includes_video_dir(api_client, tmp_path, settings):
    resource_root = tmp_path / "resource"
    video_dir = tmp_path / "videos-external"
    cover_dir = resource_root / "cover"
    video_dir.mkdir(parents=True)
    cover_dir.mkdir(parents=True)

    settings.RESOURCE_DIR = resource_root
    settings.VIDEO_DIR = video_dir
    settings.COVER_DIR = cover_dir
    settings.AVATAR_DIR = resource_root / "avatar"
    settings.RECOMMENDATION_COVER_DIR = resource_root / "recommendation_cover"
    for d in (settings.AVATAR_DIR, settings.RECOMMENDATION_COVER_DIR):
        d.mkdir(parents=True, exist_ok=True)
    settings.VIDEO_HOST_DIR = "E:/NASSAV/video"

    (video_dir / "ABC-001.mp4").write_bytes(b"x" * 100)

    resp = api_client.get("/nassav/api/storage/stats")
    overview = resp.json()["data"]["overview"]
    assert overview["video_dir"] == "E:/NASSAV/video"
    video_row = next(r for r in overview["categories"] if r["id"] == "video")
    assert video_row["path"] == "E:/NASSAV/video"


@pytest.mark.django_db
def test_storage_paths_get(api_client, tmp_path, settings):
    video_dir = tmp_path / "v"
    video_dir.mkdir()
    settings.VIDEO_DIR = video_dir
    settings.VIDEO_HOST_DIR = str(video_dir.resolve())
    settings.RESOURCE_DIR = tmp_path / "resource"
    settings.RESOURCE_DIR.mkdir()

    resp = api_client.get("/nassav/api/storage/paths")
    assert resp.status_code == 200
    data = resp.json()["data"]
    assert data["video_dir"] == str(video_dir.resolve())


@pytest.mark.django_db
def test_storage_paths_put_updates_env(monkeypatch, api_client, tmp_path, settings):
    monkeypatch.delenv("NASSAV_ENV_PATH", raising=False)
    env_path = tmp_path / ".env"
    env_path.write_text("SECRET_KEY=test\n", encoding="utf-8")
    monkeypatch.setattr(settings, "BASE_DIR", tmp_path)
    settings.VIDEO_DIR = tmp_path / "old"
    settings.RESOURCE_DIR = tmp_path / "resource"

    target = tmp_path / "new-video"
    resp = api_client.put(
        "/nassav/api/storage/paths",
        {"video_dir": str(target)},
        format="json",
    )
    assert resp.status_code == 200
    assert target.is_dir()
    body = resp.json()["data"]
    assert body["video_dir"] == str(target.resolve())

    text = env_path.read_text(encoding="utf-8")
    assert "NASSAV_VIDEO_DIR=" in text
    assert "VIDEO_HOST_DIR=" in text


@pytest.mark.django_db
def test_storage_paths_put_xvideo_dir_applies_immediately(
    monkeypatch, api_client, tmp_path, settings
):
    monkeypatch.delenv("NASSAV_ENV_PATH", raising=False)
    env_path = tmp_path / ".env"
    env_path.write_text("SECRET_KEY=test\n", encoding="utf-8")
    config_path = tmp_path / "config.yaml"
    config_path.write_text(
        "Storage:\n  VideoDir: null\n  XVideoDir: null\n", encoding="utf-8"
    )
    monkeypatch.setattr(settings, "BASE_DIR", tmp_path)
    settings.CONFIG_PATH = config_path
    settings.XVIDEO_DIR = tmp_path / "old-x"
    settings.RESOURCE_DIR = tmp_path / "resource"
    settings.CONFIG = {"Storage": {}}

    target = tmp_path / "new-x"
    resp = api_client.put(
        "/nassav/api/storage/paths",
        {"xvideo_dir": str(target)},
        format="json",
    )
    assert resp.status_code == 200
    body = resp.json()
    assert body["data"]["requires_restart"] is False
    assert body["data"]["xvideo_dir"] == str(target.resolve())
    assert target.is_dir()
    assert settings.XVIDEO_DIR == target.resolve()

    env_text = env_path.read_text(encoding="utf-8")
    assert "NASSAV_XVIDEO_DIR=" in env_text
    yaml_text = config_path.read_text(encoding="utf-8")
    assert "XVideoDir:" in yaml_text
    assert "null" not in yaml_text.split("XVideoDir:", 1)[1].splitlines()[0]

    listed = api_client.get("/nassav/api/storage/paths")
    assert listed.json()["data"]["xvideo_dir"] == str(target.resolve())


@pytest.mark.django_db
def test_extended_paths_are_persisted_without_moving_files(
    api_client, tmp_path, settings
):
    from nassav.storage_locations import saved_locations

    settings.BASE_DIR = tmp_path / "backend"
    old = tmp_path / "old-photos"
    old.mkdir()
    (old / "original.jpg").write_bytes(b"original")
    settings.PHOTO_DIR = old
    new = tmp_path / "new-photos"
    response = api_client.put(
        "/nassav/api/storage/paths",
        {"directories": {"photo_dir": str(new)}},
        format="json",
    )
    assert response.status_code == 200
    assert response.json()["data"]["requires_restart"] is True
    assert settings.PHOTO_DIR == old
    assert (old / "original.jpg").exists()
    assert not (new / "original.jpg").exists()
    assert saved_locations(settings.BASE_DIR)["photo_dir"] == str(new.resolve())
    rows = api_client.get("/nassav/api/storage/paths").json()["data"]["directories"]
    photo = next(row for row in rows if row["key"] == "photo_dir")
    assert photo["pending_path"] == str(new.resolve())
    assert {"subtitle_dir", "subtitle_data_dir", "subtitle_work_dir"}.issubset(
        {row["key"] for row in rows}
    )


@pytest.mark.django_db
@pytest.mark.parametrize(
    "payload",
    [{"unknown_dir": "/tmp/unknown"}, {"photo_dir": "../outside"}, {"photo_dir": ""}],
)
def test_extended_paths_reject_invalid_updates(api_client, tmp_path, settings, payload):
    settings.BASE_DIR = tmp_path
    response = api_client.put(
        "/nassav/api/storage/paths", {"directories": payload}, format="json"
    )
    assert response.status_code == 400
    assert not (tmp_path / "config/storage-locations.json").exists()


def test_subtitle_directory_falls_back_to_legacy_files(settings, tmp_path):
    from nassav.subtitles.files import existing_sidecar, sidecar

    settings.VIDEO_DIR = tmp_path / "videos"
    settings.VIDEO_DIR.mkdir()
    settings.SUBTITLE_DIR = tmp_path / "subs"
    video = settings.VIDEO_DIR / "TEST.mp4"
    legacy = video.with_suffix(".ja.srt")
    legacy.write_text("legacy", encoding="utf-8")
    destination = sidecar(video, "ja")
    assert destination.is_relative_to(settings.SUBTITLE_DIR)
    assert existing_sidecar(video, "ja") == legacy
    destination.parent.mkdir(parents=True)
    destination.write_text("new", encoding="utf-8")
    assert existing_sidecar(video, "ja") == destination


def test_saved_locations_apply_after_restart(settings, tmp_path):
    from nassav.storage_locations import apply_locations, save_locations

    settings.BASE_DIR = tmp_path
    new = tmp_path / "photos"
    save_locations({"photo_dir": str(new)})
    namespace = {
        "BASE_DIR": tmp_path,
        "RESOURCE_DIR": tmp_path / "resources",
        "LOG_DIR": tmp_path / "logs",
    }
    apply_locations(namespace)
    assert namespace["PHOTO_DIR"] == new.resolve()

"""Phase 4 localized refactor tests (TD-013 unified deletion & refresh_m3u8)."""

from unittest.mock import patch

import pytest
from django.conf import settings
from django.contrib.auth import get_user_model
from nassav.models import AVResource
from nassav.resource_service import delete_resource_files_and_backup
from rest_framework.test import APIClient


def _operator_client():
    user_model = get_user_model()
    user, _ = user_model.objects.get_or_create(
        username=settings.NASSAV_OPERATOR_USERNAME,
        defaults={"is_staff": True, "is_superuser": True},
    )
    client = APIClient()
    client.force_authenticate(user=user)
    return client


def _seed_media_files(tmp_path, settings, avid: str):
    cover_dir = tmp_path / "covers"
    video_dir = tmp_path / "videos"
    backup_root = tmp_path / "backups"
    thumb_root = cover_dir / "thumbnails"
    cover_dir.mkdir(exist_ok=True)
    video_dir.mkdir(exist_ok=True)
    backup_root.mkdir(exist_ok=True)
    for size in ("small", "medium", "large"):
        (thumb_root / size).mkdir(parents=True, exist_ok=True)
        (thumb_root / size / f"{avid}.jpg").write_bytes(b"thumb")
    (cover_dir / f"{avid}.webp").write_bytes(b"cover")
    (video_dir / f"{avid}.mp4").write_bytes(b"video")
    (backup_root / avid).mkdir(exist_ok=True)
    (backup_root / avid / "meta.json").write_text("{}", encoding="utf-8")

    settings.COVER_DIR = cover_dir
    settings.VIDEO_DIR = video_dir
    settings.RESOURCE_BACKUP_DIR = backup_root
    settings.THUMBNAIL_DIR = thumb_root
    return cover_dir, video_dir, backup_root, thumb_root


def test_delete_resource_files_and_backup_removes_all_variants(tmp_path, settings):
    cover_dir, video_dir, backup_root, thumb_root = _seed_media_files(
        tmp_path, settings, "DEL-001"
    )
    deleted = delete_resource_files_and_backup("del-001", include_html=False)
    assert "DEL-001.mp4" in deleted
    assert "DEL-001.webp" in deleted
    assert "thumbnail/small/DEL-001.jpg" in deleted
    assert not (video_dir / "DEL-001.mp4").exists()
    assert not (cover_dir / "DEL-001.webp").exists()
    assert not (thumb_root / "large" / "DEL-001.jpg").exists()
    assert not (backup_root / "DEL-001").exists()


@pytest.mark.django_db
def test_batch_delete_and_single_delete_both_remove_thumbnails(tmp_path, settings):
    client = _operator_client()

    cover_dir, video_dir, backup_root, thumb_root = _seed_media_files(
        tmp_path, settings, "DEL-002"
    )
    AVResource.objects.create(avid="DEL-002", original_title="Test 2")
    r_single = client.delete("/nassav/api/resource/DEL-002")
    assert r_single.status_code == 200
    assert not (thumb_root / "medium" / "DEL-002.jpg").exists()
    assert not (cover_dir / "DEL-002.webp").exists()
    assert not AVResource.objects.filter(avid="DEL-002").exists()

    cover_dir, video_dir, backup_root, thumb_root = _seed_media_files(
        tmp_path, settings, "DEL-003"
    )
    AVResource.objects.create(avid="DEL-003", original_title="Test 3")
    r_batch = client.post(
        "/nassav/api/resources/batch",
        {"actions": [{"action": "delete-all", "avid": "DEL-003"}]},
        format="json",
    )
    assert r_batch.status_code == 200
    assert r_batch.json()["data"]["results"][0]["code"] == 200
    assert not (thumb_root / "small" / "DEL-003.jpg").exists()
    assert not (cover_dir / "DEL-003.webp").exists()
    assert not AVResource.objects.filter(avid="DEL-003").exists()


@pytest.mark.django_db
def test_refresh_resource_respects_refresh_m3u8_false():
    AVResource.objects.create(
        avid="REF-001",
        source="Jable",
        m3u8="https://example.com/existing.m3u8",
        original_title="Old",
        source_title="Old",
    )
    client = _operator_client()

    with (
        patch(
            "nassav.resource_service.ResourceService._get_source_info",
            side_effect=AssertionError("_get_source_info should not be called"),
        ),
        patch(
            "nassav.resource_service.ResourceService._save_all_resources",
            return_value={
                "resource": AVResource.objects.get(avid="REF-001"),
                "cover_saved": False,
                "metadata_saved": True,
                "scraped": True,
            },
        ),
    ):
        resp = client.post(
            "/nassav/api/resource/refresh/REF-001",
            {"refresh_m3u8": False, "refresh_metadata": True},
            format="json",
        )

    assert resp.status_code == 200
    data = resp.json()["data"]
    assert data["m3u8_refreshed"] is False
    assert data["m3u8_updated"] is False
    assert data["metadata_refreshed"] is True

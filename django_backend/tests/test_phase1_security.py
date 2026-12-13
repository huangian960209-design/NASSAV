"""Phase 1 security and core bug-fix tests (TD-001, TD-003, TD-005)."""

from unittest.mock import patch

import pytest
from django.conf import settings
from django.contrib.auth import get_user_model
from django.core.cache import cache
from nassav.models import AVResource
from nassav.path_safety import (
    normalize_safe_avid,
    resolve_within_root,
    safe_filename_part,
)
from nassav.tasks import batch_translate_titles_task
from rest_framework.test import APIClient


def _operator_client():
    user_model = get_user_model()
    user, _ = user_model.objects.get_or_create(
        username=settings.NASSAV_OPERATOR_USERNAME,
        defaults={"is_staff": True, "is_superuser": True},
    )
    user.set_password("secret-pass-123")
    user.is_staff = True
    user.save()
    client = APIClient()
    client.force_authenticate(user=user)
    return client, user


def test_path_safety_helpers(tmp_path):
    assert normalize_safe_avid(" abcd-123 ") == "ABCD-123"
    assert normalize_safe_avid("../secret") is None
    assert normalize_safe_avid("..") is None
    assert normalize_safe_avid("a/b") is None
    assert normalize_safe_avid("a\\b") is None

    assert safe_filename_part("Actor Name") == "Actor Name"
    assert safe_filename_part("../Actor") is None
    assert safe_filename_part("..") is None
    assert safe_filename_part("a/b") is None

    root = tmp_path / "root"
    root.mkdir()
    assert (
        resolve_within_root(root, "sub", "item.jpg")
        == (root / "sub" / "item.jpg").resolve()
    )
    with pytest.raises(ValueError):
        resolve_within_root(root, "..", "outside.jpg")


@pytest.mark.django_db
def test_path_traversal_rejected_without_deleting_outside_files(tmp_path, settings):
    cover_dir = tmp_path / "covers"
    video_dir = tmp_path / "videos"
    backup_root = tmp_path / "backups"
    cover_dir.mkdir()
    video_dir.mkdir()
    backup_root.mkdir()

    outside_dir = tmp_path / "outside_target"
    outside_dir.mkdir()
    outside_file = outside_dir / "keep.txt"
    outside_file.write_text("do-not-delete", encoding="utf-8")

    settings.COVER_DIR = cover_dir
    settings.VIDEO_DIR = video_dir
    settings.RESOURCE_BACKUP_DIR = backup_root

    client, _ = _operator_client()

    r_cover = client.get(
        "/nassav/api/resource/cover", {"avid": "../outside_target/keep"}
    )
    assert r_cover.status_code == 400

    r_abspath = client.get(
        "/nassav/api/downloads/abspath", {"avid": "../outside_target/keep"}
    )
    assert r_abspath.status_code == 400

    r_del_dl = client.delete("/nassav/api/downloads/..")
    assert r_del_dl.status_code == 400

    r_del_res = client.delete("/nassav/api/resource/..")
    assert r_del_res.status_code == 400

    r_batch = client.post(
        "/nassav/api/resources/batch",
        {"actions": [{"action": "delete-all", "avid": "../outside_target"}]},
        format="json",
    )
    assert r_batch.status_code == 200
    assert r_batch.json()["data"]["results"][0]["code"] == 400
    assert outside_dir.exists()
    assert outside_file.exists()


@pytest.mark.django_db
def test_batch_translate_titles_task_uses_original_title():
    AVResource.objects.create(
        avid="TEST-001",
        original_title="テストタイトル",
        source_title="",
        translation_status="pending",
    )

    with patch(
        "nassav.translator.translator_manager.batch_translate",
        return_value=["測試標題"],
    ):
        result = batch_translate_titles_task.run(avids=["TEST-001"], skip_existing=True)

    assert result["success"] is True
    assert result["translated"] == 1
    refreshed = AVResource.objects.get(avid="TEST-001")
    assert refreshed.translated_title == "測試標題"
    assert refreshed.translation_status == "completed"


@pytest.mark.django_db
def test_login_rate_limit_blocks_after_ten_failures():
    cache.clear()
    client, _ = _operator_client()
    unauth = APIClient()

    for _ in range(10):
        resp = unauth.post(
            "/nassav/api/auth/login",
            {
                "username": settings.NASSAV_OPERATOR_USERNAME,
                "password": "wrong-password",
            },
            format="json",
        )
        assert resp.status_code == 401

    blocked = unauth.post(
        "/nassav/api/auth/login",
        {"username": settings.NASSAV_OPERATOR_USERNAME, "password": "secret-pass-123"},
        format="json",
    )
    assert blocked.status_code == 429
    cache.clear()

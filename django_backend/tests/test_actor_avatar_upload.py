"""使用者上傳演員頭像 API 測試。"""

import io

import pytest
from django.conf import settings
from django.core.files.uploadedfile import SimpleUploadedFile
from PIL import Image


def _jpeg_bytes(width: int = 120, height: int = 120, color=(200, 80, 80)) -> bytes:
    buffer = io.BytesIO()
    Image.new("RGB", (width, height), color=color).save(buffer, format="JPEG")
    return buffer.getvalue()


@pytest.mark.django_db
def test_upload_actor_avatar(api_client, actor_factory, tmp_path):
    settings.AVATAR_DIR = tmp_path / "avatar"
    settings.AVATAR_DIR.mkdir(parents=True, exist_ok=True)

    actor = actor_factory(name="上傳測試演員")
    payload = _jpeg_bytes()

    response = api_client.post(
        f"/nassav/api/actors/{actor.id}/avatar",
        {"file": SimpleUploadedFile("avatar.jpg", payload, content_type="image/jpeg")},
        format="multipart",
    )
    assert response.status_code == 200
    body = response.json()
    assert body["code"] == 200
    assert body["data"]["avatar_filename"] == f"user_{actor.id}.jpg"

    actor.refresh_from_db()
    assert actor.avatar_filename == f"user_{actor.id}.jpg"
    assert (settings.AVATAR_DIR / actor.avatar_filename).is_file()

    list_response = api_client.get("/nassav/api/actors/", {"id": str(actor.id)})
    actor_row = list_response.json()["data"][0]
    assert actor_row["avatar_filename"] == f"user_{actor.id}.jpg"
    assert actor_row["avatar_url"] is None

    avatar_response = api_client.get(f"/nassav/api/actors/{actor.id}/avatar")
    assert avatar_response.status_code == 200
    assert avatar_response["Content-Type"].startswith("image/")


@pytest.mark.django_db
def test_upload_actor_avatar_rejects_invalid_image(api_client, actor_factory, tmp_path):
    settings.AVATAR_DIR = tmp_path / "avatar"
    settings.AVATAR_DIR.mkdir(parents=True, exist_ok=True)

    actor = actor_factory(name="無效圖片")
    payload = b"not-an-image"

    response = api_client.post(
        f"/nassav/api/actors/{actor.id}/avatar",
        {"file": SimpleUploadedFile("avatar.jpg", payload, content_type="image/jpeg")},
        format="multipart",
    )
    assert response.status_code == 400
    assert response.json()["code"] == 400


@pytest.mark.django_db
def test_delete_user_uploaded_avatar(api_client, actor_factory, tmp_path):
    settings.AVATAR_DIR = tmp_path / "avatar"
    settings.AVATAR_DIR.mkdir(parents=True, exist_ok=True)

    actor = actor_factory(name="刪除測試")
    upload = api_client.post(
        f"/nassav/api/actors/{actor.id}/avatar",
        {
            "file": SimpleUploadedFile(
                "avatar.jpg", _jpeg_bytes(), content_type="image/jpeg"
            )
        },
        format="multipart",
    )
    assert upload.json()["code"] == 200

    delete_response = api_client.delete(f"/nassav/api/actors/{actor.id}/avatar")
    assert delete_response.status_code == 200
    assert delete_response.json()["code"] == 200

    actor.refresh_from_db()
    assert actor.avatar_filename is None
    assert actor.avatar_url is None

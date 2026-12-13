"""使用者自訂演員頭像上傳與儲存。"""

from __future__ import annotations

import io
from pathlib import Path

from django.conf import settings
from django.core.files.uploadedfile import UploadedFile
from PIL import Image, UnidentifiedImageError

from nassav.constants import ACTOR_AVATAR_PLACEHOLDER_URLS
from nassav.models import Actor

# 標記為本地使用者上傳，避免與 Javbus URL 混淆或被一致性腳本重新下載
ACTOR_AVATAR_USER_UPLOAD_URL = "local://user-upload"

MAX_UPLOAD_BYTES = 5 * 1024 * 1024
ALLOWED_UPLOAD_CONTENT_TYPES = frozenset(
    {
        "image/jpeg",
        "image/png",
        "image/webp",
        "image/gif",
    }
)


class ActorAvatarUploadError(ValueError):
    """頭像上傳驗證或儲存失敗。"""


def is_user_uploaded_avatar(actor: Actor) -> bool:
    return str(actor.avatar_url or "").strip() == ACTOR_AVATAR_USER_UPLOAD_URL


def user_avatar_filename(actor_id: int) -> str:
    return f"user_{int(actor_id)}.jpg"


def _avatar_dir() -> Path:
    path = Path(settings.AVATAR_DIR)
    path.mkdir(parents=True, exist_ok=True)
    return path


def _remove_avatar_file(filename: str | None) -> None:
    name = str(filename or "").strip()
    if not name:
        return
    path = _avatar_dir() / name
    if path.is_file():
        path.unlink()


def save_user_avatar(actor: Actor, uploaded: UploadedFile) -> str:
    """驗證圖片、正規化為 JPEG 並寫入 AVATAR_DIR。"""
    if uploaded is None:
        raise ActorAvatarUploadError("請選擇要上傳的圖片")

    size = int(getattr(uploaded, "size", 0) or 0)
    if size <= 0:
        raise ActorAvatarUploadError("上傳的檔案為空")
    if size > MAX_UPLOAD_BYTES:
        raise ActorAvatarUploadError("圖片大小不可超過 5 MB")

    content_type = (
        str(getattr(uploaded, "content_type", "") or "").split(";")[0].strip().lower()
    )
    if content_type and content_type not in ALLOWED_UPLOAD_CONTENT_TYPES:
        raise ActorAvatarUploadError("僅支援 JPEG、PNG、WebP 或 GIF 圖片")

    raw = uploaded.read()
    if not raw:
        raise ActorAvatarUploadError("上傳的檔案為空")
    if len(raw) > MAX_UPLOAD_BYTES:
        raise ActorAvatarUploadError("圖片大小不可超過 5 MB")

    try:
        image = Image.open(io.BytesIO(raw))
        image.load()
    except (UnidentifiedImageError, OSError) as exc:
        raise ActorAvatarUploadError("無法辨識的圖片格式") from exc

    if image.mode in ("RGBA", "LA", "P"):
        background = Image.new("RGB", image.size, (255, 255, 255))
        if image.mode == "P":
            image = image.convert("RGBA")
        alpha = image.split()[-1] if "A" in image.getbands() else None
        background.paste(image, mask=alpha)
        image = background
    elif image.mode != "RGB":
        image = image.convert("RGB")

    actor_id = int(actor.pk)
    filename = user_avatar_filename(actor_id)
    dest_path = _avatar_dir() / filename

    previous_filename = str(actor.avatar_filename or "").strip()
    buffer = io.BytesIO()
    image.save(buffer, format="JPEG", quality=90, optimize=True)
    dest_path.write_bytes(buffer.getvalue())

    actor.avatar_url = ACTOR_AVATAR_USER_UPLOAD_URL
    actor.avatar_filename = filename
    actor.save(update_fields=["avatar_url", "avatar_filename", "updated_at"])

    if previous_filename and previous_filename != filename:
        _remove_avatar_file(previous_filename)

    return filename


def clear_user_avatar(actor: Actor) -> bool:
    """移除使用者上傳的頭像；非使用者上傳則不變。"""
    if not is_user_uploaded_avatar(actor):
        return False

    _remove_avatar_file(actor.avatar_filename)
    actor.avatar_url = None
    actor.avatar_filename = None
    actor.save(update_fields=["avatar_url", "avatar_filename", "updated_at"])
    return True


def effective_avatar_filename(actor: Actor) -> str | None:
    """列表 API 用：占位圖 URL 視為無頭像。"""
    url = actor.avatar_url
    if url in ACTOR_AVATAR_PLACEHOLDER_URLS:
        return None
    filename = str(actor.avatar_filename or "").strip()
    return filename or None


def effective_avatar_url(actor: Actor) -> str | None:
    url = actor.avatar_url
    if url in ACTOR_AVATAR_PLACEHOLDER_URLS:
        return None
    if is_user_uploaded_avatar(actor):
        return None
    return url

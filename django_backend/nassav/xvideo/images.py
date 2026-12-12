"""X 影片封面與創作者頭像的上傳正規化。"""

from __future__ import annotations

import io
from pathlib import Path

from django.core.files.uploadedfile import UploadedFile
from PIL import Image, UnidentifiedImageError

MAX_UPLOAD_BYTES = 8 * 1024 * 1024
ALLOWED_CONTENT_TYPES = frozenset(
    {"image/jpeg", "image/png", "image/webp", "image/gif"}
)


class XImageUploadError(ValueError):
    """圖片上傳驗證或儲存失敗。"""


def save_jpeg(uploaded: UploadedFile, destination: Path) -> None:
    if uploaded is None:
        raise XImageUploadError("請選擇要上傳的圖片")
    size = int(getattr(uploaded, "size", 0) or 0)
    if size <= 0:
        raise XImageUploadError("上傳的檔案為空")
    if size > MAX_UPLOAD_BYTES:
        raise XImageUploadError("圖片大小不可超過 8 MB")
    content_type = str(getattr(uploaded, "content_type", "") or "")
    content_type = content_type.split(";")[0].strip().lower()
    if content_type and content_type not in ALLOWED_CONTENT_TYPES:
        raise XImageUploadError("僅支援 JPEG、PNG、WebP 或 GIF 圖片")

    raw = uploaded.read()
    if not raw:
        raise XImageUploadError("上傳的檔案為空")
    if len(raw) > MAX_UPLOAD_BYTES:
        raise XImageUploadError("圖片大小不可超過 8 MB")
    try:
        image = Image.open(io.BytesIO(raw))
        image.load()
    except (UnidentifiedImageError, OSError) as exc:
        raise XImageUploadError("無法讀取圖片") from exc

    if image.mode not in ("RGB", "L"):
        image = image.convert("RGB")
    elif image.mode == "L":
        image = image.convert("RGB")

    destination.parent.mkdir(parents=True, exist_ok=True)
    image.save(destination, format="JPEG", quality=90)

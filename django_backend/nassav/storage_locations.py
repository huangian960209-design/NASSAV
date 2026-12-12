"""Persistent directory overrides shared by API and workers after restart."""

from __future__ import annotations

import json
import os
from pathlib import Path
from threading import Lock

from django.conf import settings
from django_project.brand import env_get

# key, label, Django setting, resource-relative default
LOCATIONS = (
    ("resource_dir", "資源根目錄", "RESOURCE_DIR", ""),
    ("cover_dir", "影片封面", "COVER_DIR", "cover"),
    ("thumbnail_dir", "影片縮圖", "THUMBNAIL_DIR", "cover/thumbnails"),
    ("avatar_dir", "女優頭像", "AVATAR_DIR", "avatar"),
    (
        "recommendation_cover_dir",
        "推薦封面快取",
        "RECOMMENDATION_COVER_DIR",
        "recommendation_cover",
    ),
    ("xvideo_cover_dir", "X 影片封面", "XVIDEO_COVER_DIR", "xvideo_cover"),
    ("xvideo_meta_dir", "X 推文與縮圖", "XVIDEO_META_DIR", "xvideo_cover"),
    ("xvideo_avatar_dir", "X 創作者頭像", "XVIDEO_AVATAR_DIR", "xvideo_avatar"),
    ("photo_dir", "照片庫原圖與縮圖", "PHOTO_DIR", "photos"),
    ("photo_source_dir", "照片掃描來源", "PHOTO_SOURCE_DIR", ""),
    ("subtitle_dir", "字幕檔案", "SUBTITLE_DIR", ""),
    ("subtitle_data_dir", "字幕模型與引擎資料", "SUBTITLE_DATA_DIR", "subtitle-engine"),
    ("subtitle_work_dir", "字幕暫存工作", "SUBTITLE_WORK_DIR", "subtitle-work"),
    ("backup_dir", "資源備份", "RESOURCE_BACKUP_DIR", "resource_backup"),
    ("database_dir", "SQLite 資料庫（先複製資料庫檔）", "DATABASE_DIR", ""),
    ("user_settings_dir", "使用者偏好設定", "USER_SETTINGS_DIR", ""),
    ("log_dir", "日誌", "LOG_DIR", ""),
)
_lock = Lock()


def config_file(base):
    return Path(base) / "config" / "storage-locations.json"


def saved_locations(base):
    file = config_file(base)
    if not file.exists():
        return {}
    data = json.loads(file.read_text(encoding="utf-8"))
    if not isinstance(data, dict):
        raise TypeError("儲存位置設定格式無效")
    return data


def list_locations():
    saved = saved_locations(settings.BASE_DIR)
    root = Path(settings.RESOURCE_DIR)
    rows = []
    for key, label, attr, relative in LOCATIONS:
        value = getattr(settings, attr, None)
        if value is None and relative:
            value = root / relative
        if key == "photo_source_dir" and not value:
            value = env_get("NYXIA_PHOTO_SOURCE_DIR", "NASSAV_PHOTO_SOURCE_DIR") or (
                getattr(settings, "CONFIG", {}) or {}
            ).get("Storage", {}).get("PhotoSourceDir")
        if key == "subtitle_data_dir" and key not in saved:
            from .subtitles.engine import configuration

            value = configuration()["data"]
        if key == "database_dir":
            db = settings.DATABASES["default"]
            if "sqlite" not in db["ENGINE"]:
                continue
            value = Path(db["NAME"]).parent
        if key == "user_settings_dir":
            value = Path(settings.USER_SETTINGS_PATH).parent
        if key == "backup_dir" and not hasattr(settings, attr):
            value = Path(settings.BASE_DIR) / "resource_backup"
        if key == "subtitle_work_dir" and not hasattr(settings, attr):
            value = None
        rows.append(
            {
                "key": key,
                "label": label,
                "path": str(value) if value else "",
                "pending_path": saved.get(key),
                "requires_restart": True,
            }
        )
    return rows


def save_locations(values):
    allowed = {row[0] for row in LOCATIONS}
    if not isinstance(values, dict) or not values or set(values) - allowed:
        raise ValueError("不支援的儲存目錄設定")
    normalized = {}
    for key, raw in values.items():
        text = str(raw or "").strip().strip('"').strip("'")
        path = Path(text).expanduser()
        if (
            not text
            or not path.is_absolute()
            or ".." in path.parts
            or "\n" in text
            or "\r" in text
        ):
            raise ValueError("請提供有效的絕對目錄路徑")
        if path.exists() and not path.is_dir():
            raise ValueError("路徑必須是資料夾")
        if key == "database_dir":
            db = settings.DATABASES["default"]
            if (
                "sqlite" not in db["ENGINE"]
                or not (path / Path(db["NAME"]).name).is_file()
            ):
                raise ValueError(
                    "請先停止程式並複製既有 SQLite 資料庫至新目錄，避免建立空白資料庫"
                )
        normalized[key] = str(path.resolve())
    with _lock:
        file = config_file(settings.BASE_DIR)
        data = saved_locations(settings.BASE_DIR)
        data.update(normalized)
        for directory in normalized.values():
            Path(directory).mkdir(parents=True, exist_ok=True)
        file.parent.mkdir(parents=True, exist_ok=True)
        temporary = file.with_suffix(".tmp")
        temporary.write_text(
            json.dumps(data, ensure_ascii=False, indent=2) + "\n", encoding="utf-8"
        )
        os.replace(temporary, file)
    return {
        "directories": list_locations(),
        "requires_restart": True,
        "files_moved": False,
    }


def apply_locations(namespace):
    values = saved_locations(namespace["BASE_DIR"])
    old_root = Path(namespace["RESOURCE_DIR"])
    root = Path(values.get("resource_dir") or old_root)
    old_log = Path(namespace["LOG_DIR"])
    for key, _label, attr, relative in LOCATIONS:
        if key in values:
            namespace[attr] = Path(values[key])
        elif relative and root != old_root:
            namespace[attr] = root / relative
    if "subtitle_data_dir" in values:
        os.environ["NASSAV_SUBTITLE_DATA_DIR"] = values["subtitle_data_dir"]
    if "photo_source_dir" in values:
        os.environ["NASSAV_PHOTO_SOURCE_DIR"] = values["photo_source_dir"]
    if "database_dir" in values:
        db = namespace["DATABASES"]["default"]
        destination = Path(values["database_dir"]) / Path(db["NAME"]).name
        if "sqlite" not in db["ENGINE"] or not destination.is_file():
            raise ValueError(
                "指定的 SQLite 資料庫不存在，已停止啟動以避免建立空白資料庫"
            )
        db["NAME"] = destination
    if "user_settings_dir" in values:
        namespace["USER_SETTINGS_PATH"] = (
            Path(values["user_settings_dir"])
            / Path(namespace["USER_SETTINGS_PATH"]).name
        )
    if "log_dir" in values:
        for handler in namespace.get("LOGGING", {}).get("handlers", {}).values():
            filename = handler.get("filename")
            if filename and Path(filename).parent == old_log:
                handler["filename"] = str(namespace["LOG_DIR"] / Path(filename).name)
    for key, _label, attr, _relative in LOCATIONS:
        if key in values or (_relative and root != old_root):
            Path(namespace[attr]).mkdir(parents=True, exist_ok=True)

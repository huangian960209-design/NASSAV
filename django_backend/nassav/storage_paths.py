"""Read/update video and X-video storage locations for settings UI."""

from __future__ import annotations

import json
import os
import re
from pathlib import Path

from django.conf import settings
from django_project.brand import env_get


def _repo_root() -> Path:
    return Path(settings.BASE_DIR).resolve().parent


def category_display_path(category_id: str, directory: Path) -> str:
    """Host-facing path for storage tables (video uses VIDEO_HOST_DIR when set)."""
    if category_id == "video":
        host_video_dir = getattr(settings, "VIDEO_HOST_DIR", None)
        if host_video_dir:
            return str(host_video_dir).rstrip("/\\")
        try:
            return str(directory.resolve())
        except OSError:
            return str(directory.absolute())
    try:
        return str(directory.resolve()) if directory.exists() else str(directory)
    except OSError:
        return str(directory.absolute())


def get_video_storage_config() -> dict:
    video_dir = Path(settings.VIDEO_DIR)
    display_dir = category_display_path("video", video_dir)
    storage = (getattr(settings, "CONFIG", None) or {}).get("Storage") or {}
    if not isinstance(storage, dict):
        storage = {}

    source = "default"
    if env_get("NYXIA_VIDEO_DIR", "NASSAV_VIDEO_DIR"):
        source = "env"
    elif storage.get("VideoDir"):
        source = "config"

    env_files = []
    for candidate in _env_write_targets():
        if candidate.is_file():
            env_files.append(str(candidate.resolve()))

    xvideo_dir = Path(settings.XVIDEO_DIR)
    xvideo_source = "default"
    if env_get("NYXIA_XVIDEO_DIR", "NASSAV_XVIDEO_DIR"):
        xvideo_source = "env"
    elif storage.get("XVideoDir"):
        xvideo_source = "config"

    from .storage_locations import list_locations

    return {
        "directories": list_locations(),
        "video_dir": display_dir,
        "video_dir_effective": str(video_dir.resolve())
        if video_dir.exists()
        else str(video_dir),
        "xvideo_dir": category_display_path("xvideo", xvideo_dir),
        "xvideo_source": xvideo_source,
        "resource_root": str(Path(settings.RESOURCE_DIR).resolve()),
        "source": source,
        "env_files": env_files,
        "requires_restart": True,
    }


def _env_write_targets() -> list[Path]:
    """Desktop uses NASSAV_ENV_PATH; development also keeps django and repo .env."""
    ordered: list[Path] = []
    seen: set[Path] = set()

    def add(path: Path, *, required: bool) -> None:
        try:
            key = path.resolve()
        except OSError:
            key = path
        if key in seen:
            return
        if not required and not path.is_file():
            return
        seen.add(key)
        ordered.append(path)

    env_override = env_get("NYXIA_ENV_PATH", "NASSAV_ENV_PATH")
    if env_override:
        add(Path(env_override), required=True)
    add(Path(settings.BASE_DIR) / ".env", required=True)
    add(_repo_root() / ".env", required=False)
    return ordered


def _normalize_video_dir(raw: str) -> Path:
    text = (raw or "").strip().strip('"').strip("'")
    if not text:
        raise ValueError("影片目錄不可為空")
    path = Path(text).expanduser()
    if not path.is_absolute():
        raise ValueError("請提供絕對路徑（例如 E:/Nyxia/video）")
    if ".." in path.parts:
        raise ValueError("路徑不可包含 ..")
    return path


def _upsert_env_assignment(
    env_path: Path, key: str, value: str, *, comment: str
) -> None:
    """Update or append KEY=value; quote values that contain spaces."""
    display_value = value.replace("\\", "/")
    if re.search(r"\s", display_value):
        assignment = f'{key}="{display_value}"'
    else:
        assignment = f"{key}={display_value}"

    lines: list[str] = []
    if env_path.is_file():
        lines = env_path.read_text(encoding="utf-8").splitlines()

    found = False
    out: list[str] = []
    for line in lines:
        stripped = line.strip()
        if not stripped or stripped.startswith("#") or "=" not in stripped:
            out.append(line)
            continue
        name, _, _rest = stripped.partition("=")
        if name.strip() == key:
            out.append(assignment)
            found = True
        else:
            out.append(line)
    if not found:
        if out and out[-1].strip():
            out.append("")
        out.append(f"# {comment}")
        out.append(assignment)

    env_path.parent.mkdir(parents=True, exist_ok=True)
    env_path.write_text("\n".join(out).rstrip() + "\n", encoding="utf-8")


def update_video_storage_dir(raw_path: str) -> dict:
    """
    Persist video directory to local .env files and create the directory.
    Running workers/API must be restarted to pick up the new path.
    """
    target = _normalize_video_dir(raw_path)
    target.mkdir(parents=True, exist_ok=True)
    resolved = str(target.resolve())

    updated: list[str] = []
    for env_path in _env_write_targets():
        _upsert_env_assignment(
            env_path,
            "NASSAV_VIDEO_DIR",
            resolved,
            comment="影片下載目錄（由設定頁更新）",
        )
        _upsert_env_assignment(
            env_path, "VIDEO_HOST_DIR", resolved, comment="影片下載目錄（由設定頁更新）"
        )
        if env_path.name == ".env" and env_path.parent == _repo_root():
            _upsert_env_assignment(
                env_path,
                "NASSAV_VIDEO_HOST_DIR",
                resolved,
                comment="影片下載目錄（由設定頁更新）",
            )
        updated.append(str(env_path.resolve()))

    return {
        "video_dir": resolved,
        "updated_files": updated,
        "requires_restart": True,
    }


def _write_xvideo_dir_yaml(directory: str) -> str | None:
    """Keep Storage.XVideoDir so a desktop restart still finds the folder.

    The packaged desktop app rewrites its .env from desktop.json and drops
    unknown keys. config.yaml is left in place and is the fallback when
    NASSAV_XVIDEO_DIR is absent.
    """
    config_path = getattr(settings, "CONFIG_PATH", None)
    if not config_path:
        return None
    path = Path(config_path)
    if not path.is_file():
        return None

    rendered = json.dumps(directory.replace("\\", "/"), ensure_ascii=False)
    line = f"  XVideoDir: {rendered}"
    text = path.read_text(encoding="utf-8")
    if re.search(r"(?m)^[ \t]*XVideoDir\s*:", text):
        text = re.sub(r"(?m)^[ \t]*XVideoDir\s*:.*$", line, text, count=1)
    elif re.search(r"(?m)^Storage:\s*$", text):
        text = re.sub(r"(?m)^Storage:\s*$", f"Storage:\n{line}", text, count=1)
    else:
        text = text.rstrip() + f"\n\nStorage:\n{line}\n"
    if not text.endswith("\n"):
        text += "\n"
    path.write_text(text, encoding="utf-8")
    return str(path.resolve())


def update_xvideo_storage_dir(raw_path: str) -> dict:
    """Persist the X-video scan directory and use it in this process immediately."""
    target = _normalize_video_dir(raw_path)
    target.mkdir(parents=True, exist_ok=True)
    resolved = str(target.resolve())

    updated: list[str] = []
    for env_path in _env_write_targets():
        _upsert_env_assignment(
            env_path,
            "NASSAV_XVIDEO_DIR",
            resolved,
            comment="X 影片掃描目錄（由設定頁更新）",
        )
        updated.append(str(env_path.resolve()))

    yaml_path = _write_xvideo_dir_yaml(resolved)
    if yaml_path:
        updated.append(yaml_path)

    settings.XVIDEO_DIR = Path(resolved)
    normalized_xvideo = resolved.replace("\\", "/")
    os.environ["NYXIA_XVIDEO_DIR"] = normalized_xvideo
    os.environ["NASSAV_XVIDEO_DIR"] = normalized_xvideo
    config = getattr(settings, "CONFIG", None)
    if isinstance(config, dict):
        storage = config.get("Storage")
        if not isinstance(storage, dict):
            storage = {}
            config["Storage"] = storage
        storage["XVideoDir"] = resolved.replace("\\", "/")

    return {
        "xvideo_dir": resolved,
        "updated_files": updated,
        "requires_restart": False,
    }

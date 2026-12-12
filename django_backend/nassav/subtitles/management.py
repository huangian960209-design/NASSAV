"""Read-only postproduction capabilities, separate from playback discovery."""

from .engine import configuration
from .files import existing_sidecar
from .pipeline import digest, VERSION
from .postprocess import cache_path, load_bounded
from .versions import history as version_history


def inspect_management(video, tracks):
    try:
        manifest_path = video.with_suffix(".uav-subtitles.json")
        manifest = load_bounded(manifest_path)
    except (OSError, ValueError):
        manifest = {}
    for track in tracks:
        entry = manifest.get("tracks", {}).get(track["language"], {})
        actual = digest(existing_sidecar(video, track["language"]))
        managed = entry.get("accepted_sha256") == actual or (
            entry.get("generator") in ("uav", "jable")
            and entry.get("srt_sha256") == actual
        )
        track.update(
            source="外部／恢復版本"
            if entry.get("recovery_origin")
            else "ASR"
            if managed and track["language"] == "ja"
            else "AI 翻譯"
            if managed
            else "手動／未知來源",
            protected=not managed,
            file_status="可讀取",
            modified=bool(entry) and not managed,
        )
    path = cache_path(video, configuration()["data"])
    try:
        cache = load_bounded(path)
        source = next((t for t in tracks if t["language"] == "ja"), None)
        # Media identity is verified again by the isolated runner before writing.
        valid = bool(
            source
            and not source["protected"]
            and cache.get("version") == VERSION
            and cache.get("source_sha256") == digest(existing_sidecar(video, "ja"))
        )
    except (OSError, ValueError, TypeError):
        valid = False
    try:
        history = load_bounded(path.with_suffix(".history.json"))
        restore_languages = list(history[-1]["before"]) if history else []
    except (OSError, ValueError, KeyError, TypeError):
        restore_languages = []
    return {
        "versions": version_history(video, configuration()["data"]),
        "translation_settings": manifest.get("nassav_translation_settings"),
        "cache_ready": valid,
        "realign_ready": False,
        "restore_languages": restore_languages,
        "alignment_notice": "目前引擎未提供獨立強制對齊，不會自動改為重新辨識",
        "cache_notice": "時間戳快取可用"
        if valid
        else "缺少有效時間戳快取，請明確執行完整重新生成",
    }

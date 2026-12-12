"""Immutable subtitle snapshots. Origin is independent of permission to edit."""

import hashlib
import json
import os
import tempfile
import base64
from datetime import datetime, timezone
from pathlib import Path

from .entities import entity_write_lock


def location(video, data):
    key = hashlib.sha256(str(Path(video).resolve()).encode()).hexdigest()
    return Path(data) / "versions" / key


def atomic(path, content):
    path.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.NamedTemporaryFile(dir=path.parent, delete=False) as handle:
        temporary = Path(handle.name)
        handle.write(content)
    try:
        os.replace(temporary, path)
    finally:
        temporary.unlink(missing_ok=True)


def record(video, data, paths, operation, origin):
    """Validate every candidate before publishing an atomic active-version index."""
    from .files import parse_srt

    root = location(video, data)
    root.mkdir(parents=True, exist_ok=True)
    index = root / "index.json"
    with entity_write_lock(index):
        state = json.loads(index.read_text(encoding="utf-8")) if index.exists() else {}
        pending = []
        for language, path in paths.items():
            content = Path(path).read_bytes()
            parse_srt(content.decode("utf-8-sig"))
            digest = hashlib.sha256(content).hexdigest()
            entries = state.get(language, [])
            if entries and entries[-1]["content_hash"] == digest:
                continue
            entry = {
                "revision": entries[-1]["revision"] + 1 if entries else 1,
                "parent_revision": entries[-1]["revision"] if entries else None,
                "content_hash": digest,
                "operation": operation,
                "origin": origin,
                "created_at": datetime.now(timezone.utc).isoformat(),
            }
            pending.append((digest, content))
            state[language] = [*entries, entry]
        for digest, content in pending:
            atomic(root / (digest + ".srt"), content)
        atomic(index, json.dumps(state, ensure_ascii=False).encode())
    return state


def history(video, data):
    index = location(video, data) / "index.json"
    return json.loads(index.read_text(encoding="utf-8")) if index.exists() else {}


def delete_revision(video, language, revision, expected_revision):
    from .files import LANGUAGES
    from .engine import configuration

    if (
        language not in LANGUAGES
        or isinstance(revision, bool)
        or not isinstance(revision, int)
    ):
        raise ValueError("版本或語言無效")
    data = configuration()["data"]
    root = location(video, data)
    index = root / "index.json"
    with entity_write_lock(index):
        if (root / "pending.json").exists():
            raise ValueError("字幕尚有待恢復的工作，暫時無法刪除版本")
        state = history(video, data)
        entries = state.get(language, [])
        if not entries or entries[-1]["revision"] != expected_revision:
            raise ValueError("版本已更新，請重新整理")
        if revision == entries[-1]["revision"]:
            raise ValueError("無法刪除目前使用中的版本")
        entry = next((e for e in entries if e["revision"] == revision), None)
        if entry is None:
            raise ValueError("版本不存在")
        original = index.read_bytes()
        state[language] = [e for e in entries if e["revision"] != revision]
        atomic(index, json.dumps(state, ensure_ascii=False).encode())
        try:
            if not any(
                e["content_hash"] == entry["content_hash"]
                for rows in state.values()
                for e in rows
            ):
                (root / (entry["content_hash"] + ".srt")).unlink(missing_ok=True)
        except OSError:
            atomic(index, original)
            raise
        return state


def recover(video, data):
    journal = location(video, data) / "pending.json"
    if not journal.exists():
        return
    for name, content in json.loads(journal.read_text(encoding="utf-8")).items():
        path = Path(name)
        if content is None:
            path.unlink(missing_ok=True)
        else:
            atomic(path, base64.b64decode(content))
    journal.unlink()


def begin(video, data, paths):
    recover(video, data)
    journal = location(video, data) / "pending.json"
    originals = {
        str(Path(p).resolve()): base64.b64encode(Path(p).read_bytes()).decode()
        if Path(p).exists()
        else None
        for p in paths
    }
    atomic(journal, json.dumps(originals).encode())
    return journal


def repair(video):
    from .files import existing_sidecar, tracks, sidecar
    from .engine import configuration

    paths = {
        t["language"]: existing_sidecar(video, t["language"]) for t in tracks(video)
    }
    revisions = record(
        video, configuration()["data"], paths, "repair", "external-or-recovered"
    )
    path = video.with_suffix(".uav-subtitles.json")
    manifest = (
        json.loads(path.read_text(encoding="utf-8"))
        if path.exists()
        else {"schema": 1, "kind": "uav_subtitle_provenance", "tracks": {}}
    )
    for lang, source in paths.items():
        entry = manifest.setdefault("tracks", {}).setdefault(lang, {})
        entry["accepted_sha256"] = hashlib.sha256(source.read_bytes()).hexdigest()
        entry["recovery_origin"] = "external-or-recovered"
        legacy = sidecar(video, lang, legacy=True)
        if legacy != source:
            if legacy.exists():
                record(
                    video,
                    configuration()["data"],
                    {lang: legacy},
                    "legacy-backup",
                    "unknown",
                )
            atomic(legacy, source.read_bytes())
    atomic(path, json.dumps(manifest, ensure_ascii=False).encode())
    record(video, configuration()["data"], paths, "repair", "external-or-recovered")
    return revisions


def restore(video, language, revision, expected_revision):
    from .files import LANGUAGES, existing_sidecar, sidecar, parse_srt
    from .engine import configuration

    if (
        language not in LANGUAGES
        or isinstance(revision, bool)
        or not isinstance(revision, int)
    ):
        raise ValueError("版本或語言無效")
    data = configuration()["data"]
    state = history(video, data)
    entries = state.get(language, [])
    if not entries or entries[-1]["revision"] != expected_revision:
        raise ValueError("版本已更新，請重新整理")
    entry = next((e for e in entries if e["revision"] == revision), None)
    if entry is None:
        raise ValueError("版本不存在")
    content = (location(video, data) / (entry["content_hash"] + ".srt")).read_bytes()
    if hashlib.sha256(content).hexdigest() != entry["content_hash"]:
        raise ValueError("版本備份驗證失敗")
    parse_srt(content.decode("utf-8-sig"))
    current = existing_sidecar(video, language)
    if hashlib.sha256(current.read_bytes()).hexdigest() != entries[-1]["content_hash"]:
        raise ValueError("字幕已在外部修改，請先修復版本紀錄")
    destinations = {current, sidecar(video, language, legacy=True)}
    originals = {p: p.read_bytes() if p.exists() else None for p in destinations}
    try:
        for p in destinations:
            atomic(p, content)
        result = record(video, data, {language: current}, "restore", entry["origin"])
    except Exception:
        for p, original in originals.items():
            if original is None:
                p.unlink(missing_ok=True)
            else:
                atomic(p, original)
        raise
    # Accept the restored content without disguising its original provenance.
    path = video.with_suffix(".uav-subtitles.json")
    manifest = (
        json.loads(path.read_text(encoding="utf-8"))
        if path.exists()
        else {"schema": 1, "kind": "uav_subtitle_provenance", "tracks": {}}
    )
    track = manifest.setdefault("tracks", {}).setdefault(language, {})
    track["accepted_sha256"] = entry["content_hash"]
    track["recovery_origin"] = entry["origin"]
    atomic(path, json.dumps(manifest, ensure_ascii=False).encode())
    return result

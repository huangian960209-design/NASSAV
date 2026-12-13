"""Per-video, reviewable person lexicons. Never rewrite subtitle dialogue."""

import hashlib
import json
import os
import re
import tempfile
import uuid
import unicodedata
from contextlib import contextmanager
from datetime import datetime, timezone
from abc import ABC, abstractmethod
from pathlib import Path

VERSION = 1
BLOCKED = {
    "先生",
    "あなた",
    "お兄ちゃん",
    "お姉ちゃん",
    "東京",
    "日本",
    "会社",
    "お客",
    "皆",
    "みな",
}


def entity_path(video, data):
    key = hashlib.sha256(str(Path(video).resolve()).encode()).hexdigest()
    return Path(data) / "entities" / f"{key}.json"


def load_entities(video, data):
    path = entity_path(video, data)
    if not path.exists():
        return {"version": VERSION, "revision": 0, "characters": [], "excluded": []}
    if path.stat().st_size > 2 * 1024 * 1024:
        raise ValueError("人物詞庫過大")
    result = json.loads(path.read_text(encoding="utf-8"))
    if result.get("version") != VERSION:
        raise ValueError("人物詞庫版本不支援")
    result.setdefault("excluded", [])
    return result


def validate_characters(characters):
    if not isinstance(characters, list) or len(characters) > 100:
        raise ValueError("人物詞庫最多 100 人")
    result, identifiers = [], set()
    for item in characters:
        if not isinstance(item, dict):
            raise ValueError("人物資料格式無效")
        identifier = item.get("id") or uuid.uuid4().hex
        if (
            not re.fullmatch(r"[a-zA-Z0-9_-]{1,64}", identifier)
            or identifier in identifiers
        ):
            raise ValueError("人物 ID 無效或重複")
        identifiers.add(identifier)
        entry = {"id": identifier}
        for field in ("name_ja", "name_zh", "name_en"):
            value = item.get(field, "")
            if (
                not isinstance(value, str)
                or len(value) > 80
                or any(ord(c) < 32 for c in value)
            ):
                raise ValueError("人名需為單行文字，最多 80 字")
            entry[field] = value.strip()
        if not any(entry[field] for field in ("name_ja", "name_zh", "name_en")):
            raise ValueError("至少填寫一種人名")
        aliases = item.get("aliases", [])
        if (
            not isinstance(aliases, list)
            or len(aliases) > 30
            or any(
                not isinstance(v, str)
                or not v.strip()
                or len(v) > 80
                or any(ord(c) < 32 for c in v)
                for v in aliases
            )
        ):
            raise ValueError("別名資料無效")
        entry["aliases"] = list(dict.fromkeys(v.strip() for v in aliases))
        zh_aliases = item.get("zh_aliases", [])
        if (
            not isinstance(zh_aliases, list)
            or len(zh_aliases) > 30
            or any(
                not isinstance(v, str)
                or not v.strip()
                or len(v) > 80
                or any(ord(c) < 32 for c in v)
                for v in zh_aliases
            )
        ):
            raise ValueError("中文字幕姓名對照無效")
        entry["zh_aliases"] = list(dict.fromkeys(v.strip() for v in zh_aliases))
        color = item.get(
            "color", int(hashlib.sha256(identifier.encode()).hexdigest(), 16) % 6
        )
        if isinstance(color, bool) or not isinstance(color, int) or not 0 <= color < 6:
            raise ValueError("請使用預設人名色盤")
        if not isinstance(item.get("confirmed", False), bool):
            raise ValueError("確認狀態無效")
        entry.update(
            color=color,
            confirmed=item.get("confirmed", False),
            confidence=1.0 if item.get("confirmed") else 0.5,
        )
        result.append(entry)
    return result


def exclusion_key(name):
    """Exact, Unicode-normalized identity only; never fuzzy or substring matching."""
    return unicodedata.normalize("NFKC", name).strip().casefold()


def excluded_names(excluded):
    return {
        exclusion_key(name)
        for person in excluded
        for name in [
            person.get("name_ja", ""),
            person.get("name_zh", ""),
            person.get("name_en", ""),
            *person.get("aliases", []),
        ]
        if name
    }


def validate_excluded(excluded, previous):
    if not isinstance(excluded, list) or len(excluded) > 1000:
        raise ValueError("排除候選最多 1000 筆")
    # Apply the same bounded names/aliases rules without the normal 100-person limit.
    result, identifiers = [], set()
    old = {item["id"]: item for item in previous}
    for item in excluded:
        if not isinstance(item, dict) or not isinstance(item.get("id"), str):
            raise ValueError("排除候選格式無效")
        entry = validate_characters([item])[0]
        if entry["id"] in identifiers:
            raise ValueError("排除候選 ID 重複")
        identifiers.add(entry["id"])
        entry = {
            key: entry[key]
            for key in ("id", "name_ja", "name_zh", "name_en", "aliases")
        }
        prior = old.get(entry["id"], {})
        same = all(prior.get(key) == value for key, value in entry.items())
        entry["excluded_at"] = (
            prior["excluded_at"]
            if same and prior.get("excluded_at")
            else datetime.now(timezone.utc).isoformat()
        )
        entry["source"] = "user-deletion"
        result.append(entry)
    return result


@contextmanager
def entity_write_lock(path):
    """Per-video OS lock; crash releases ownership, including on Windows."""
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.with_suffix(".lock").open("a+b") as handle:
        if handle.tell() == 0:
            handle.write(b"0")
            handle.flush()
        handle.seek(0)
        if os.name == "nt":
            import msvcrt

            try:
                msvcrt.locking(handle.fileno(), msvcrt.LK_LOCK, 1)
            except OSError as exc:
                raise ValueError("人物詞庫正在更新，請稍後重試") from exc
        else:
            import fcntl

            fcntl.flock(handle.fileno(), fcntl.LOCK_EX)
        try:
            yield
        finally:
            if os.name == "nt":
                handle.seek(0)
                msvcrt.locking(handle.fileno(), msvcrt.LK_UNLCK, 1)
            else:
                fcntl.flock(handle.fileno(), fcntl.LOCK_UN)


def save_entities(video, data, characters, revision, excluded=None):
    with entity_write_lock(entity_path(video, data)):
        return _save_entities(video, data, characters, revision, excluded)


def _save_entities(video, data, characters, revision, excluded):
    current = load_entities(video, data)
    if (
        not isinstance(revision, int)
        or isinstance(revision, bool)
        or current["revision"] != revision
    ):
        raise ValueError("人物詞庫已更新，請重新整理再修改")
    result = {
        "version": VERSION,
        "revision": revision + 1,
        "characters": validate_characters(characters),
        "excluded": validate_excluded(
            current["excluded"] if excluded is None else excluded, current["excluded"]
        ),
    }
    payload = json.dumps(result, ensure_ascii=False)
    if len(payload.encode("utf-8")) > 2 * 1024 * 1024:
        raise ValueError("人物詞庫過大，請減少人物或排除紀錄")
    path = entity_path(video, data)
    path.parent.mkdir(parents=True, exist_ok=True)
    temporary = None
    try:
        with tempfile.NamedTemporaryFile(
            mode="w", encoding="utf-8", dir=path.parent, delete=False
        ) as handle:
            temporary = Path(handle.name)
            handle.write(payload)
        os.replace(temporary, path)
    finally:
        if temporary is not None:
            temporary.unlink(missing_ok=True)
    return result


class EntityRecognizer(ABC):
    @abstractmethod
    def candidates(self, text):
        """Return evidence-backed candidates, not unreviewed identities."""


class SubtitleEntityRecognizer(EntityRecognizer):
    def candidates(self, text):
        # Honorific evidence is only a candidate heuristic, not calibrated NER confidence.
        return sorted(
            {
                m.group(1)
                for m in re.finditer(
                    r"([一-龯ァ-ヶ]{2,6})(?:さん|ちゃん|くん|先生|様)", text
                )
                if m.group(1) not in BLOCKED
            }
        )


def recognize_entities(engine, video, data, progress, cancelled, *, backend=None):
    from contextlib import ExitStack

    from .postprocess import cue_records

    source = Path(engine.subtitle_paths(video)["ja"])
    if not source.is_file():
        raise ValueError("缺少日文來源字幕，請先產生或匯入來源；不會自動執行 ASR")
    cues = cue_records(engine, source)
    source_text = "\n".join(c["text"] for c in cues)
    try:
        from .postprocess import cache_path, load_bounded
        from .pipeline import digest, VERSION

        cache = load_bounded(cache_path(video, data))
        if cache.get("version") == VERSION and cache.get("source_sha256") == digest(
            source
        ):
            source_text = "\n".join(r["text"] for r in cache["records"])
    except (OSError, ValueError, KeyError, TypeError):
        pass
    current = load_entities(video, data)
    blocked_names = excluded_names(current["excluded"])
    known = {c["name_ja"] for c in current["characters"]}
    candidates = SubtitleEntityRecognizer().candidates(source_text)
    method = "honorific-candidates-review-required"
    from .translation import OllamaTranslationProvider, LARGE_MODEL, model_identity

    try:
        provider = OllamaTranslationProvider(
            Path(data), model=LARGE_MODEL, identity=model_identity(LARGE_MODEL)
        )
    except Exception:
        provider = None
    with ExitStack() as stack:
        if provider is not None:
            original_endpoint = getattr(provider, "endpoint", None)
            if hasattr(provider, "session") and hasattr(provider.session, "close"):
                stack.callback(provider.session.close)
            if backend is not None:
                endpoint = stack.enter_context(
                    backend.ollama_session(
                        LARGE_MODEL, model_identity(LARGE_MODEL), cancelled
                    )
                )
                if endpoint:
                    provider.endpoint = endpoint

                    def _restore_endpoint(ep=original_endpoint):
                        provider.endpoint = ep

                    stack.callback(_restore_endpoint)
        if provider is not None:
            text = source_text
            extracted = set(candidates)
            for start in range(0, len(text), 1800):
                if cancelled():
                    raise engine.SubtitleCancelled()
                chunk = text[start : start + 1800]
                reply = provider.request(
                    "Extract only PERSON names explicitly present in this Japanese dialogue. Exclude places, organizations, titles, kinship words and pronouns. Do not translate or infer names. Return only a JSON array of exact name strings, without honorifics. Dialogue:\n"
                    + chunk,
                    cancelled,
                )
                try:
                    names = json.loads(reply)
                except ValueError as exc:
                    raise ValueError(
                        "本機模型的人名候選格式無效，原字幕未變更"
                    ) from exc
                if not isinstance(names, list) or len(names) > 100:
                    raise ValueError("本機模型人名候選過多或格式無效")
                extracted.update(
                    n
                    for n in names
                    if isinstance(n, str)
                    and 1 < len(n) <= 40
                    and n in chunk
                    and n not in BLOCKED
                )
                progress(
                    "entities",
                    min(90, int((start + len(chunk)) * 90 / max(1, len(text)))),
                )
            candidates = sorted(extracted)
            method = "local-hymt3-7b-context-and-honorific-review-required"
        characters = list(current["characters"])
        for index, name in enumerate(candidates):
            if cancelled():
                raise engine.SubtitleCancelled()
            if exclusion_key(name) in blocked_names:
                continue
            if name not in known and len(characters) < 100:
                identifier = hashlib.sha256(("ja:" + name).encode()).hexdigest()[:24]
                characters.append(
                    {
                        "id": identifier,
                        "name_ja": name,
                        "name_zh": "",
                        "name_en": "",
                        "aliases": [],
                        "confirmed": False,
                    }
                )
            progress("entities", int((index + 1) * 100 / max(1, len(candidates))))
        # Fill missing translations on reruns too, preserving every manually edited name.
        for person in characters:
            if not person.get("name_ja") or all(
                person.get(field) for field in ("name_zh", "name_en")
            ):
                continue
            if provider is None:
                raise ValueError("人名翻譯需要本機 Hy-MT3 7B 模型，請確認模型後重試")
            if cancelled():
                raise engine.SubtitleCancelled()
            reply = provider.request(
                "Translate/transliterate this Japanese PERSON name into Traditional Chinese "
                "and English (romanization). Preserve identity; do not add titles or invent "
                "a full name. Return only a JSON object with name_zh and name_en, both "
                "nonempty single-line strings. Japanese name: "
                + json.dumps(person["name_ja"], ensure_ascii=False),
                cancelled,
            )
            try:
                translated = json.loads(reply)
                for field in ("name_zh", "name_en"):
                    value = translated[field]
                    if (
                        not isinstance(value, str)
                        or not value.strip()
                        or len(value) > 80
                        or any(ord(c) < 32 for c in value)
                    ):
                        raise ValueError("invalid name")
                    if not person.get(field):
                        person[field] = value.strip()
            except (ValueError, KeyError, TypeError) as exc:
                raise ValueError("本機模型的人名翻譯格式無效，人物詞庫未變更") from exc
        # Resolve existing subtitle spellings using paired dialogue, never guess by sound.
        paths = engine.subtitle_paths(video)
        zh_path = paths.get("zh-TW") or paths.get("zh")
        if provider is not None and zh_path and Path(zh_path).is_file():
            zh_cues = cue_records(engine, Path(zh_path))
            by_time = {(c["start"], c["end"]): c["text"] for c in zh_cues}
            for person in characters:
                pairs = [
                    {"ja": cue["text"], "zh": by_time[(cue["start"], cue["end"])]}
                    for cue in cues
                    if person.get("name_ja") and person["name_ja"] in cue["text"]
                    if (cue["start"], cue["end"]) in by_time
                ][:12]
                if not pairs:
                    continue
                if cancelled():
                    raise engine.SubtitleCancelled()
                reply = provider.request(
                    "Find the Chinese spellings of ONLY this Japanese person's name in "
                    "the paired subtitle dialogue. Return a JSON array of exact name strings "
                    "copied from the Chinese text, excluding titles. Do not translate, infer "
                    "new spellings or include other people. Return [] if uncertain. Person: "
                    + json.dumps(person["name_ja"], ensure_ascii=False)
                    + "\nDialogue: "
                    + json.dumps(pairs, ensure_ascii=False),
                    cancelled,
                )
                try:
                    spellings = json.loads(reply)
                    if not isinstance(spellings, list) or len(spellings) > 30:
                        raise ValueError("invalid spellings")
                    evidence = "\n".join(pair["zh"] for pair in pairs)
                    person["zh_aliases"] = list(
                        dict.fromkeys(
                            person.get("zh_aliases", [])
                            + [
                                n
                                for n in spellings
                                if isinstance(n, str)
                                and 1 < len(n) <= 40
                                and n in evidence
                                and not any(ord(c) < 32 for c in n)
                            ]
                        )
                    )[:30]
                except (ValueError, TypeError) as exc:
                    raise ValueError(
                        "中文字幕人名對照格式無效，人物詞庫未變更"
                    ) from exc
    result = save_entities(video, data, characters, current["revision"])
    return {
        "no_speech": False,
        "entity_candidates": len(result["characters"]),
        "entity_method": method,
    }

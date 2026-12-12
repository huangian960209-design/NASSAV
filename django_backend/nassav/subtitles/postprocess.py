"""Cache-only subtitle editing, with verified mappings and reversible publication."""

import hashlib
import json
from pathlib import Path

from .pipeline import cache_layers, cue_records, digest, owned
from .segmentation import SubtitleSegmenter, SubtitleTimingValidator

POSTPROCESS = (
    "resegment",
    "segment_only",
    "punctuate",
    "reflow",
    "realign",
    "optimize",
    "restore",
)


def cache_path(video, data):
    key = hashlib.sha256(str(Path(video).resolve()).encode()).hexdigest()
    return Path(data) / "timing-cache" / f"{key}.json"


def load_bounded(path):
    if path.stat().st_size > 64 * 1024 * 1024:
        raise ValueError("字幕快取超過大小限制")
    return json.loads(path.read_text(encoding="utf-8"))


def render(engine, cues):
    return engine.render_srt(
        [
            engine.SrtCue(
                str(i),
                f"{engine._format_srt_timestamp(c['start'])} --> {engine._format_srt_timestamp(c['end'])}",
                c["text"],
            )
            for i, c in enumerate(cues, 1)
        ]
    )


def capture_revision(engine, video, data, languages):
    paths = engine.subtitle_paths(video)
    before = {
        lang: Path(paths[lang]).read_text(encoding="utf-8-sig")
        for lang in languages
        if owned(engine, video, lang)
    }
    if not before:
        return None
    try:
        cache = load_bounded(cache_path(video, data))
    except FileNotFoundError:
        cache = {}
    manifest = engine._load_subtitle_provenance(engine._subtitle_provenance_path(video))
    return {
        "before": before,
        "cache": cache,
        "tracks": {lang: manifest["tracks"][lang] for lang in before},
    }


def save_revision(engine, video, data, revision):
    if revision is None:
        return
    path = cache_path(video, data).with_suffix(".history.json")
    try:
        history = load_bounded(path)
    except FileNotFoundError:
        history = []
    revision["after"] = {
        lang: digest(engine.subtitle_paths(video)[lang]) for lang in revision["before"]
    }
    path.parent.mkdir(parents=True, exist_ok=True)
    timing = cache_path(video, data)
    if not timing.exists():
        engine._atomic_write_text(str(timing), "{}")
    engine._atomic_write_text(
        str(path), json.dumps([*history[-4:], revision], ensure_ascii=False)
    )


def mapped_translation(cues, source):
    """Only merge complete mapped cues. Never split a translation proportionally."""
    result, index = [], 0
    for segment in source:
        group = []
        while index < len(cues) and cues[index]["start"] < segment["end"]:
            group.append(cues[index])
            index += 1
        if (
            not group
            or group[0]["start"] != segment["start"]
            or group[-1]["end"] != segment["end"]
        ):
            raise ValueError(
                "翻譯缺少新切點的文字對齊映射；請改選日文，或明確執行重新翻譯"
            )
        if any(
            c["start"] < segment["start"] or c["end"] > segment["end"] for c in group
        ):
            raise ValueError("翻譯映射不足，無法保留文字並精確重新斷句")
        result.append(dict(segment, text="\n".join(c["text"] for c in group)))
    if index != len(cues):
        raise ValueError("翻譯映射未涵蓋完整字幕")
    return result


def run_postprocess(pipeline, languages):
    engine, video = pipeline.engine, pipeline.video
    operation = pipeline.operation
    if operation in ("realign", "optimize"):
        raise ValueError(
            "目前引擎未提供獨立強制對齊；不會改為重新辨識。請保留現有時間軸或明確選擇完整重新生成"
        )
    pipeline.check_cancel()
    pipeline.progress("timing_cache", None)
    path = pipeline.cache_path
    history_path = path.with_suffix(".history.json")
    history_path.parent.mkdir(parents=True, exist_ok=True)
    manifest_path = engine._subtitle_provenance_path(video)
    manifest = engine._load_subtitle_provenance(manifest_path)
    paths = engine.subtitle_paths(video)
    if not languages or any(lang not in ("ja", "en", "zh-TW") for lang in languages):
        raise ValueError("請選擇既有字幕語言")
    before = {}
    for lang in languages:
        if not owned(engine, video, lang):
            raise ValueError("手動修改或來源不明的字幕受保護，無法執行後製")
        before[lang] = Path(paths[lang]).read_text(encoding="utf-8-sig")
    if operation == "restore":
        history = load_bounded(history_path)
        revision = history[-1]
        if set(languages) != set(revision["before"]):
            raise ValueError("還原時請選擇上次後製的全部語言")
        for lang in languages:
            if digest(paths[lang]) != revision["after"][lang]:
                raise ValueError("字幕已在後製後變更，無法安全還原")
        output = revision["before"]
        restored_cache = revision["cache"]
    elif operation in ("punctuate", "reflow"):
        from .presentation import finish_cues

        try:
            cache = load_bounded(path)
        except FileNotFoundError:
            cache = {}
        restored_cache = dict(cache)
        output = {}
        for lang in languages:
            cues = cue_records(engine, paths[lang])
            finished = finish_cues(
                cues,
                pipeline.settings,
                punctuation=operation == "punctuate",
                reflow=operation == "reflow",
            )
            SubtitleTimingValidator(pipeline.settings).validate(finished, source=cues)
            output[lang] = render(engine, finished)
    else:
        try:
            cache = load_bounded(path)
        except (OSError, ValueError) as exc:
            raise ValueError(
                "缺少有效時間戳快取；請明確選擇完整重新生成以建立快取"
            ) from exc
        from .pipeline import VERSION

        if (
            cache.get("version") != VERSION
            or cache.get("media") != pipeline.media
            or cache.get("source_sha256") != digest(paths["ja"])
            or not owned(engine, video, "ja")
        ):
            raise ValueError("來源時間戳快取已失效，請明確選擇完整重新生成")
        records = cache.get("records")
        if not isinstance(records, list) or not records:
            raise ValueError("缺少原始辨識與時間戳資料")
        if cache.get("layers") and cache["layers"] != cache_layers(
            records, cache.get("source_segments")
        ):
            raise ValueError(
                "辨識、對齊或分段快取版本／完整性不符，請明確選擇完整重新生成"
            )
        validator = SubtitleTimingValidator(pipeline.settings)
        from .pipeline import bind_cache

        cache = bind_cache(cache, cue_records(engine, paths["ja"]), pipeline.settings)
        records = cache["records"]
        validator.validate(cue_records(engine, paths["ja"]), source=records)
        pipeline.progress("segmentation", 0)
        segmented = SubtitleSegmenter(pipeline.settings).segment(records)
        validator.validate(segmented, source=records, duration=cache.get("duration"))
        output = {}
        for lang in languages:
            cues = (
                segmented
                if lang == "ja"
                else mapped_translation(cue_records(engine, paths[lang]), segmented)
            )
            validator.validate(
                cues,
                source=cue_records(engine, paths[lang]),
                duration=cache.get("duration"),
            )
            from .presentation import finish_cues

            output[lang] = render(engine, finish_cues(cues, pipeline.settings))
        # All languages are checked before the first write.
        pipeline.progress("segmentation", 100)
        pipeline.progress("timing_validation", 100)
        restored_cache = (
            dict(cache, source_segments=segmented) if "ja" in languages else cache
        )
        restored_cache["layers"] = cache_layers(
            records, restored_cache.get("source_segments")
        )
    if operation != "restore":
        try:
            history = load_bounded(history_path)
        except FileNotFoundError:
            history = []
        revision = {
            "before": before,
            "cache": cache,
            "tracks": json.loads(
                json.dumps({lang: manifest["tracks"][lang] for lang in languages})
            ),
            "after": {
                lang: hashlib.sha256(text.encode("utf-8")).hexdigest()
                for lang, text in output.items()
            },
        }
        history = [*history[-4:], revision]
        engine._atomic_write_text(
            str(history_path), json.dumps(history, ensure_ascii=False)
        )
    pipeline.check_cancel()
    pipeline.progress("saving", 0)
    # Publication journal remains on disk if a later language write fails.
    original_manifest = json.loads(json.dumps(manifest))
    original_cache = path.read_text(encoding="utf-8") if path.exists() else "{}"
    try:
        for lang, text in output.items():
            if not owned(engine, video, lang):
                raise ValueError("字幕已被修改，已停止後製")
            engine._atomic_write_text(paths[lang], text)
            if operation == "restore" and lang in revision.get("tracks", {}):
                manifest["tracks"][lang] = dict(revision["tracks"][lang])
            manifest["tracks"][lang]["srt_sha256"] = digest(paths[lang])
            if "accepted_sha256" in manifest["tracks"][lang]:
                manifest["tracks"][lang]["accepted_sha256"] = digest(paths[lang])
            if lang != "ja" and operation != "restore":
                manifest["tracks"][lang]["translation_signature"] = ""
        if operation != "restore":
            # Hash the published bytes, including the writer's newline convention.
            revision["after"] = {lang: digest(paths[lang]) for lang in languages}
            engine._atomic_write_text(
                str(history_path), json.dumps(history, ensure_ascii=False)
            )
        if "ja" in languages:
            restored_cache["source_sha256"] = digest(paths["ja"])
            for lang in ("en", "zh-TW"):
                if lang in manifest["tracks"]:
                    manifest["tracks"][lang]["translation_signature"] = ""
        engine._save_subtitle_provenance(manifest_path, manifest)
        engine._atomic_write_text(
            str(path), json.dumps(restored_cache, ensure_ascii=False)
        )
        if operation == "restore":
            engine._atomic_write_text(
                str(history_path), json.dumps(history[:-1], ensure_ascii=False)
            )
    except Exception:
        for lang, text in before.items():
            engine._atomic_write_text(paths[lang], text)
        engine._save_subtitle_provenance(manifest_path, original_manifest)
        engine._atomic_write_text(str(path), original_cache)
        if operation != "restore":
            engine._atomic_write_text(
                str(history_path), json.dumps(history[:-1], ensure_ascii=False)
            )
        raise
    pipeline.progress("saving", 100)
    return {
        "no_speech": False,
        "postprocessed": languages,
        "restored": operation == "restore",
    }

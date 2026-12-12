"""Layered local timing cache and safe app-owned subtitle reprocessing."""

import hashlib
import json
from dataclasses import asdict
from pathlib import Path

from .segmentation import (
    SegmentationSettings,
    SubtitleSegmenter,
    SubtitleTimingValidator,
)
from .timing_evidence import NativeTimingEvidenceMatcher, evidence_summary

VERSION = "native-segmentation-v1"


def install_accepted_versions(engine, video, operation):
    """Explicit regeneration may replace a verified, previously backed-up revision."""
    if operation not in ("regenerate", "retranslate"):
        return
    original = getattr(engine, "_subtitle_track_state", None)
    state_type = getattr(engine, "_SubtitleTrackState", None)
    if original is None or state_type is None:
        return
    paths = {str(Path(p).resolve()) for p in engine.subtitle_paths(video).values()}

    def state(language, path, entry, *args, **kwargs):
        current = original(language, path, entry, *args, **kwargs)
        if (
            current.status == "manual"
            and isinstance(entry, dict)
            and entry.get("recovery_origin")
            and str(Path(path).resolve()) in paths
            and Path(path).is_file()
            and entry.get("accepted_sha256") == digest(path)
        ):
            return state_type(
                "current"
                if language == "ja" and operation == "retranslate"
                else "stale",
                digest(path),
            )
        return current

    engine._subtitle_track_state = state


OPERATIONS = (
    "generate",
    "resegment",
    "segment_only",
    "entities",
    "punctuate",
    "reflow",
    "realign",
    "retranslate",
    "regenerate",
    "optimize",
    "restore",
)


def digest(path):
    return hashlib.sha256(Path(path).read_bytes()).hexdigest()


def cache_layers(records, segments):
    def checksum(value):
        return hashlib.sha256(
            json.dumps(
                value, sort_keys=True, ensure_ascii=False, allow_nan=False
            ).encode()
        ).hexdigest()

    return {
        "asr": {"version": 1, "sha256": checksum(records)},
        "alignment": {
            "version": 1,
            "sha256": checksum([r.get("units", []) for r in records]),
        },
        "segments": {"version": 1, "sha256": checksum(segments)},
    }


def owned(engine, video, language):
    path = Path(engine.subtitle_paths(video)[language])
    manifest = engine._load_subtitle_provenance(engine._subtitle_provenance_path(video))
    entry = manifest.get("tracks", {}).get(language, {})
    return (
        path.is_file()
        and isinstance(entry, dict)
        and (
            entry.get("accepted_sha256") == digest(path)
            or (
                entry.get("generator") in ("uav", "jable")
                and entry.get("srt_sha256") == digest(path)
            )
        )
    )


def invalidate(engine, video, languages):
    path = engine._subtitle_provenance_path(video)
    manifest = engine._load_subtitle_provenance(path)
    for language in languages:
        if owned(engine, video, language):
            entry = manifest["tracks"][language]
            entry["asr_signature" if language == "ja" else "translation_signature"] = ""
    engine._save_subtitle_provenance(path, manifest)


def bind_cache(cache, cues, settings):
    """Bind processing evidence to current dialogue; retain immutable native evidence."""
    from copy import deepcopy

    result = deepcopy(cache)
    records = cache.get("records") or []
    validator = SubtitleTimingValidator(settings)
    validator.validate(cues)
    try:
        validator.validate(cues, source=records)
    except ValueError:
        records = NativeTimingEvidenceMatcher().match(cues, records)
    validator.validate(records, source=cues)
    result.setdefault("native_records", cache.get("records", []))
    result["records"] = records
    result["source_segments"] = cues
    result["layers"] = cache_layers(records, cues)
    return result


def cue_records(engine, path):
    result = []
    for cue in engine.parse_srt(Path(path).read_text(encoding="utf-8-sig")):
        times = cue.timing.split(" --> ")

        def seconds(value):
            hours, minutes, rest = value.replace(",", ".").split(":")
            whole, milliseconds = rest.split(".")
            # Add integer milliseconds before converting once. Float addition of
            # minutes and fractional seconds can disagree with native ms bounds.
            total = ((int(hours) * 60 + int(minutes)) * 60 + int(whole)) * 1000
            return (total + int(milliseconds)) / 1000

        result.append(
            {"start": seconds(times[0]), "end": seconds(times[1]), "text": cue.text}
        )
    return result


class TimingPipeline:
    def __init__(self, engine, video, data, options, operation, progress, cancelled):
        self.engine, self.video = engine, video
        self.settings = SegmentationSettings.parse(options)
        self.operation, self.progress, self.cancelled = operation, progress, cancelled
        key = hashlib.sha256(str(Path(video).resolve()).encode()).hexdigest()
        self.cache_path = Path(data) / "timing-cache" / f"{key}.json"
        self.records = []
        self.cache = None
        self.media = engine._media_identity(video)
        self.report = {}
        self.duration = None
        install_accepted_versions(engine, video, operation)

    def check_cancel(self):
        if self.cancelled():
            raise self.engine.SubtitleCancelled()

    def prepare(self):
        from .alignment import install_native_timestamps

        self.progress("timing_cache", None)
        self.check_cancel()
        source = Path(self.engine.subtitle_paths(self.video)["ja"])
        if owned(self.engine, self.video, "ja"):
            try:
                if self.cache_path.stat().st_size > 64 * 1024 * 1024:
                    raise ValueError("Timing cache too large")
                cache = json.loads(self.cache_path.read_text(encoding="utf-8"))
                if (
                    cache["version"] == VERSION
                    and cache["media"] == self.media
                    and cache["source_sha256"] == digest(source)
                ):
                    self.cache = cache
                    self.duration = cache.get("duration")
            except (OSError, ValueError, KeyError, TypeError):
                pass
        if self.operation == "segment_only":
            if self.cache is None:
                raise ValueError(
                    "只做智慧斷句需要有效的來源時間戳快取，請先執行智慧重新斷句或重新校準"
                )
            return
        if self.operation == "retranslate" and not source.is_file():
            raise ValueError("重新翻譯需要既有日文字幕")
        if self.operation in ("resegment", "retranslate") and owned(
            self.engine, self.video, "ja"
        ):
            manifest = self.engine._load_subtitle_provenance(
                self.engine._subtitle_provenance_path(self.video)
            )
            signature = manifest["tracks"]["ja"].get("asr_signature")
            if (
                self.operation == "retranslate"
                and manifest["tracks"]["ja"].get("media_identity") != self.media
            ):
                raise ValueError("來源字幕與影片身份不一致，請先重新校準")
            if signature:
                self.engine._asr_signature = lambda profile: signature
        if self.operation in ("realign", "regenerate") or (
            self.operation != "retranslate"
            and self.settings.enabled
            and self.cache is None
            and owned(self.engine, self.video, "ja")
        ):
            invalidate(self.engine, self.video, ("ja", "en", "zh-TW"))
            self.cache = None
        elif self.operation == "retranslate":
            invalidate(self.engine, self.video, ("en", "zh-TW"))
        install_native_timestamps(self.engine, self.records)
        validate_wav = self.engine._validate_pcm16_wav

        def capture_duration(path):
            frames, duration = validate_wav(path)
            self.duration = max(self.duration or 0, duration)
            return frames, duration

        self.engine._validate_pcm16_wav = capture_duration

    def segment(self):
        self.check_cancel()
        self.progress("alignment", 100)
        self.progress("segmentation", 0)
        engine, video = self.engine, self.video
        source = Path(engine.subtitle_paths(video)["ja"])
        if not owned(engine, video, "ja"):
            self.report = {"skipped_manual": True}
            return
        original = cue_records(engine, source)
        records = self.records or (self.cache or {}).get("records") or original
        # A repaired transcript no longer matches its original ASR token text.
        try:
            SubtitleTimingValidator(self.settings).validate(original, source=records)
        except ValueError:
            records = NativeTimingEvidenceMatcher().match(original, records)
        if self.operation == "retranslate":
            return
        result = SubtitleSegmenter(self.settings).segment(records)
        self.report = SubtitleTimingValidator(self.settings).validate(
            result, source=records, duration=self.duration
        )
        self.report["duration_checked"] = self.duration is not None
        self.report["alignment_summary"] = evidence_summary(records)
        self.report["unaligned_segments"] = self.report["alignment_summary"][
            "segment_only_segments"
        ]
        self.report["alignment"] = sorted(
            {r.get("alignment", "segment-only") for r in records}
        )
        rendered = engine.render_srt(
            [
                engine.SrtCue(
                    str(index),
                    f"{engine._format_srt_timestamp(c['start'])} --> "
                    f"{engine._format_srt_timestamp(c['end'])}",
                    c["text"].strip(),
                )
                for index, c in enumerate(result, 1)
            ]
        )
        # Validate the millisecond representation too, before publishing anything.
        if not engine.parse_srt(rendered):
            raise ValueError("分段未產生有效字幕")
        self.check_cancel()
        manifest_path = engine._subtitle_provenance_path(video)
        manifest = engine._load_subtitle_provenance(manifest_path)
        if source.read_text(encoding="utf-8-sig") != rendered:
            engine._atomic_write_text(str(source), rendered)
            manifest["tracks"]["ja"]["srt_sha256"] = digest(source)
            for language in ("en", "zh-TW"):
                if language in manifest["tracks"]:
                    manifest["tracks"][language]["translation_signature"] = ""
        manifest["nassav_segmentation"] = {
            "version": VERSION,
            "settings": asdict(self.settings),
        }
        engine._save_subtitle_provenance(manifest_path, manifest)
        self.cache_path.parent.mkdir(parents=True, exist_ok=True)
        engine._atomic_write_text(
            str(self.cache_path),
            json.dumps(
                {
                    "version": VERSION,
                    "media": self.media,
                    "duration": self.duration,
                    "source_sha256": digest(source),
                    "records": records,
                    "native_records": self.records
                    or (self.cache or {}).get("native_records")
                    or records,
                    "settings": asdict(self.settings),
                    "source_segments": result,
                    "layers": cache_layers(records, result),
                },
                ensure_ascii=False,
                allow_nan=False,
            ),
        )
        self.progress("segmentation", 100)

    def validate(self, mode):
        self.check_cancel()
        self.progress("timing_validation", 0)
        engine, video = self.engine, self.video
        source = cue_records(engine, engine.subtitle_paths(video)["ja"])
        languages = {
            "ja": ("ja",),
            "en": ("en",),
            "zh": ("zh-TW",),
            "all": ("ja", "en", "zh-TW"),
        }[mode]
        reports = {}
        for language in languages:
            path = Path(engine.subtitle_paths(video)[language])
            if not path.is_file() or not owned(engine, video, language):
                continue
            cues = cue_records(engine, path)
            reports[language] = SubtitleTimingValidator(self.settings).validate(
                cues, duration=self.duration
            )
            if language != "ja" and [(c["start"], c["end"]) for c in cues] != [
                (c["start"], c["end"]) for c in source
            ]:
                raise ValueError("翻譯字幕未保留來源片段與時間軸")
        self.progress("timing_validation", 100)
        return {"timing": self.report, "tracks": reports}

"""Native timing, cache reuse, source preservation and reprocessing contracts."""

import json
from dataclasses import asdict
from types import SimpleNamespace
from unittest.mock import patch

import pytest

from nassav.subtitles.alignment import checked_units, install_native_timestamps
from nassav.subtitles.pipeline import TimingPipeline, digest
from nassav.subtitles.segmentation import (
    SegmentationSettings,
    SubtitleSegmenter,
    SubtitleTimingValidator,
)
from nassav.subtitles import service


def records():
    return [
        {
            "start": 12.0,
            "end": 24.0,
            "text": "昨日言った。今日行こう。",
            "alignment": "native",
            "units": [
                {"start": 12.0, "end": 13.1, "text": "昨日"},
                {"start": 13.1, "end": 14.0, "text": "言った。"},
                {"start": 18.0, "end": 20.0, "text": "今日"},
                {"start": 20.0, "end": 24.0, "text": "行こう。"},
            ],
        }
    ]


def test_audio_pause_keeps_absolute_time_and_does_not_fill_silence():
    source = records()
    result = SubtitleSegmenter().segment(source)
    assert [(c["start"], c["end"]) for c in result] == [(12, 14), (18, 24)]
    assert "".join(c["text"] for c in result) == source[0]["text"]
    assert (
        SubtitleTimingValidator().validate(result, duration=24, source=source)[
            "warnings"
        ]["long"]
        == 1
    )


def test_without_tokens_never_invents_alignment_and_disable_restores_source():
    source = records()
    original = {k: source[0][k] for k in ("start", "end", "text")}
    assert SubtitleSegmenter(SegmentationSettings(enabled=False)).segment(source) == [
        original
    ]
    source[0]["units"] = []
    assert SubtitleSegmenter().segment(source) == [original]


def test_timed_punctuation_stays_with_preceding_dialogue():
    from nassav.subtitles.segmentation import dialogue_text

    source = [
        {
            "start": 0,
            "end": 4.5,
            "text": "あ" * 20 + " ああ 。",
            "units": [
                {"start": 0, "end": 2, "text": "あ" * 20},
                {"start": 2.5, "end": 3.5, "text": " ああ"},
                {"start": 4, "end": 4.5, "text": " 。"},
            ],
        }
    ]
    result = SubtitleSegmenter().segment(source)
    assert [(cue["start"], cue["end"]) for cue in result] == [(0, 2), (2.5, 4.5)]
    assert "".join(cue["text"] for cue in result) == source[0]["text"]
    assert dialogue_text(result) == dialogue_text(source)
    SubtitleTimingValidator().validate(result, source=source, duration=4.5)


def test_no_split_inside_numbers_or_negation_even_under_length_pressure():
    source = [
        {
            "start": 1,
            "end": 10,
            "text": "123ない",
            "units": [
                {"start": 1, "end": 3, "text": "12"},
                {"start": 4, "end": 7, "text": "3"},
                {"start": 8, "end": 10, "text": "ない"},
            ],
        }
    ]
    assert len(SubtitleSegmenter().segment(source)) == 1


@pytest.mark.parametrize(
    "options",
    [
        [],
        {"enabled": 1},
        {"pause_ms": True},
        {"line_chars": 18.5},
        {"max_seconds": float("nan")},
        {"min_seconds": 3, "max_seconds": 1},
        {"unknown": 1},
    ],
)
def test_invalid_settings(options):
    with pytest.raises(ValueError):
        SegmentationSettings.parse(options)


@pytest.mark.parametrize(
    "cues,duration",
    [
        ([{"start": 1, "end": 1, "text": "x"}], None),
        ([{"start": -1, "end": 1, "text": "x"}], None),
        ([{"start": 1, "end": 3, "text": "x"}], 2),
        (
            [{"start": 1, "end": 3, "text": "x"}, {"start": 2, "end": 4, "text": "y"}],
            None,
        ),
    ],
)
def test_timing_errors(cues, duration):
    with pytest.raises(ValueError):
        SubtitleTimingValidator().validate(cues, duration=duration)


def test_no_source_loss_and_invalid_native_tokens_fall_back():
    with pytest.raises(ValueError):
        SubtitleTimingValidator().validate([], source=records())
    units = records()[0]["units"]
    assert checked_units(units, "different text", 12, 24) == []
    assert checked_units([{"start": -1, "end": 2, "text": "x"}], "x", 0, 2) == []


@pytest.fixture
def engine(tmp_path):
    paths = {
        lang: str(tmp_path / f"video.{lang}.srt") for lang in ("ja", "en", "zh-TW")
    }
    manifest = {"tracks": {}}

    def parse(text):
        return [
            SimpleNamespace(
                index=b.splitlines()[0],
                timing=b.splitlines()[1],
                text="\n".join(b.splitlines()[2:]),
            )
            for b in text.strip().split("\n\n")
        ]

    def stamp(seconds):
        ms = round(seconds * 1000)
        return f"{ms // 3600000:02}:{ms // 60000 % 60:02}:{ms // 1000 % 60:02},{ms % 1000:03}"

    value = SimpleNamespace(
        subtitle_paths=lambda video: paths,
        _subtitle_provenance_path=lambda video: "manifest",
        _load_subtitle_provenance=lambda path: manifest,
        _save_subtitle_provenance=lambda path, data: None,
        _media_identity=lambda video: "media-v1",
        _asr_signature=lambda profile: "asr-v1",
        _parse_whisper_cli_payload=lambda *args: [],
        _parse_reazonspeech_payload=lambda *args: [],
        _whisper_cli_batch_args=lambda *args: ["whisper", "-oj"],
        _validate_pcm16_wav=lambda path: (480000, 30),
        _atomic_write_text=lambda path, text: (
            __import__("pathlib").Path(path).write_text(text, encoding="utf-8")
        ),
        parse_srt=parse,
        SrtCue=lambda index, timing, text: SimpleNamespace(
            index=index, timing=timing, text=text
        ),
        _format_srt_timestamp=stamp,
        render_srt=lambda cues: (
            "\n\n".join(f"{c.index}\n{c.timing}\n{c.text}" for c in cues) + "\n"
        ),
        SubtitleCancelled=RuntimeError,
    )
    source = tmp_path / "video.ja.srt"
    source.write_text(
        "1\n00:00:12,000 --> 00:00:24,000\n昨日言った。今日行こう。\n", encoding="utf-8"
    )
    manifest["tracks"]["ja"] = {
        "generator": "uav",
        "srt_sha256": digest(source),
        "asr_signature": "asr-v1",
        "media_identity": "media-v1",
    }
    return value, manifest, source


def test_cache_resegments_without_asr_and_invalidates_translations(engine, tmp_path):
    native, manifest, source = engine
    manifest["tracks"]["en"] = {"translation_signature": "old"}
    pipeline = TimingPipeline(
        native,
        str(tmp_path / "video.mp4"),
        tmp_path,
        {},
        "generate",
        lambda *a: None,
        lambda: False,
    )
    pipeline.records = records()
    pipeline.duration = 30
    pipeline.segment()
    cached = json.loads(pipeline.cache_path.read_text(encoding="utf-8"))
    assert cached["records"] == records()
    assert cached["source_sha256"] == digest(source)
    assert manifest["tracks"]["en"]["translation_signature"] == ""
    replay = TimingPipeline(
        native,
        str(tmp_path / "video.mp4"),
        tmp_path,
        {"enabled": False},
        "resegment",
        lambda *a: None,
        lambda: False,
    )
    replay.prepare()
    assert replay.cache is not None
    assert manifest["tracks"]["ja"]["asr_signature"] == "asr-v1"
    replay.segment()
    assert source.read_text(encoding="utf-8").count(" --> ") == 1


def test_repaired_cue_after_native_token_boundary_uses_exact_srt_milliseconds(
    engine, tmp_path
):
    native, manifest, source = engine
    source.write_text(
        "1\n00:04:43,660 --> 00:04:44,660\n原文\n\n"
        "2\n00:04:44,660 --> 00:04:45,555\n修正文\n",
        encoding="utf-8",
    )
    manifest["tracks"]["ja"]["srt_sha256"] = digest(source)
    pipeline = TimingPipeline(
        native, "video", tmp_path, {}, "generate", lambda *a: None, lambda: False
    )
    pipeline.duration = 300
    pipeline.records = [
        {
            "start": 283.66,
            "end": 284.66,
            "text": "原文",
            "units": [{"start": 283.66, "end": 284.66, "text": "原文"}],
        },
        {"start": 284.66, "end": 285.555, "text": "舊文", "units": []},
    ]
    pipeline.segment()
    saved = json.loads(pipeline.cache_path.read_text(encoding="utf-8"))
    assert saved["source_segments"] == [
        {"start": 283.66, "end": 284.66, "text": "原文"},
        {"start": 284.66, "end": 285.555, "text": "修正文"},
    ]
    assert saved["records"][0]["units"]
    assert not saved["records"][1]["units"]
    assert saved["native_records"] == pipeline.records


def test_local_text_repair_preserves_unrelated_records_and_archives_native_evidence(
    engine, tmp_path
):
    native, manifest, source = engine
    original = records() + [
        {
            "start": 26,
            "end": 28,
            "text": "舊文",
            "alignment": "native",
            "units": [
                {"start": 26, "end": 27, "text": "舊"},
                {"start": 27, "end": 28, "text": "文"},
            ],
        }
    ]
    source.write_text(
        "1\n00:00:12,000 --> 00:00:24,000\n昨日言った。今日行こう。\n\n2\n00:00:26,000 --> 00:00:28,000\n修正文\n",
        encoding="utf-8",
    )
    manifest["tracks"]["ja"]["srt_sha256"] = digest(source)
    pipeline = TimingPipeline(
        native, "video", tmp_path, {}, "generate", lambda *a: None, lambda: False
    )
    pipeline.records = original
    pipeline.duration = 30
    pipeline.segment()
    assert pipeline.report["unaligned_segments"] == 1
    assert pipeline.report["alignment_summary"]["token_segments"] == 1
    cache = json.loads(pipeline.cache_path.read_text(encoding="utf-8"))
    assert cache["native_records"] == original
    assert cache["records"][0]["units"] == original[0]["units"]
    assert cache["records"][1]["text"] == "修正文" and not cache["records"][1]["units"]
    assert "修正文" in source.read_text(
        encoding="utf-8"
    ) and "舊文" not in source.read_text(encoding="utf-8")


def test_manual_edits_never_replaced_even_for_regeneration(engine, tmp_path):
    native, manifest, source = engine
    source.write_text("manual edit", encoding="utf-8")
    pipeline = TimingPipeline(
        native, "video", tmp_path, {}, "regenerate", lambda *a: None, lambda: False
    )
    pipeline.prepare()
    pipeline.records = records()
    pipeline.segment()
    assert source.read_text() == "manual edit"
    assert pipeline.report["skipped_manual"]
    assert manifest["tracks"]["ja"]["asr_signature"] == "asr-v1"


def test_segment_only_missing_cache_fails_without_invalidating_or_installing_asr(
    engine, tmp_path
):
    native, manifest, source = engine
    before = source.read_bytes()
    pipeline = TimingPipeline(
        native, "video", tmp_path, {}, "segment_only", lambda *a: None, lambda: False
    )
    parser = native._parse_whisper_cli_payload
    with pytest.raises(ValueError, match="時間戳快取"):
        pipeline.prepare()
    assert source.read_bytes() == before
    assert native._parse_whisper_cli_payload is parser
    assert manifest["tracks"]["ja"]["asr_signature"] == "asr-v1"


def test_realign_invalidates_only_owned_tracks_and_cancel_stops_writes(
    engine, tmp_path
):
    native, manifest, source = engine
    pipeline = TimingPipeline(
        native, "video", tmp_path, {}, "realign", lambda *a: None, lambda: False
    )
    pipeline.prepare()
    assert manifest["tracks"]["ja"]["asr_signature"] == ""
    before = source.read_bytes()
    pipeline.cancelled = lambda: True
    with pytest.raises(RuntimeError):
        pipeline.segment()
    assert source.read_bytes() == before


def test_retranslation_keeps_source_even_when_settings_change(engine, tmp_path):
    native, manifest, source = engine
    before = source.read_bytes()
    pipeline = TimingPipeline(
        native,
        "video",
        tmp_path,
        {"pause_ms": 100},
        "retranslate",
        lambda *a: None,
        lambda: False,
    )
    pipeline.prepare()
    pipeline.records = records()
    pipeline.segment()
    assert native._asr_signature(None) == "asr-v1"
    assert source.read_bytes() == before


def test_native_reazon_offsets_and_confidence_survive_without_claiming_precise_ends():
    captured = []
    engine = SimpleNamespace(
        _whisper_cli_batch_args=lambda *a: ["whisper", "-oj"],
        _parse_whisper_cli_payload=lambda *a: [],
        _parse_reazonspeech_payload=lambda *a: [
            SimpleNamespace(start=101, end=105, text="昨日。今日。")
        ],
    )
    install_native_timestamps(engine, captured)
    root = {
        "tokens": ["昨日。", "今日。"],
        "timestamps": [1, 3],
        "durations": [],
        "text": "昨日。今日。",
        "ys_log_probs": [-0.1, -0.2],
    }
    engine._parse_reazonspeech_payload(root, SimpleNamespace(start=100, end=110), 10)
    assert captured[0]["units"][1]["start"] == 103
    assert captured[0]["units"][0]["log_probability"] == -0.1
    assert captured[0]["alignment"] == "reazon-native-estimated-end"
    assert "-ojf" in engine._whisper_cli_batch_args()


@pytest.mark.django_db
def test_job_options_are_durable_and_invalid_options_rejected(resource_factory):
    resource_factory(avid="SEG-001")
    with patch("nassav.subtitle_tasks.generate_subtitles_task.apply_async"):
        job = service.enqueue(
            "SEG-001",
            "all",
            "auto",
            segmentation={"pause_ms": 500},
            operation="resegment",
        )
    assert job.segmentation == asdict(SegmentationSettings(pause_ms=500))
    assert service.serialize(job)["operation"] == "resegment"
    with pytest.raises(ValueError):
        service.enqueue("SEG-002", "all", "auto", segmentation={"pause_ms": 0})


def test_postprocess_uses_only_cache_and_can_restore(engine, tmp_path):
    from nassav.subtitles.postprocess import run_postprocess

    native, manifest, source = engine
    video = str(tmp_path / "video.mp4")
    initial = TimingPipeline(
        native, video, tmp_path, {}, "generate", lambda *a: None, lambda: False
    )
    initial.records = records()
    initial.segment()
    before = source.read_bytes()
    stages = []
    edit = TimingPipeline(
        native,
        video,
        tmp_path,
        {"enabled": False},
        "resegment",
        lambda stage, percent: stages.append(stage),
        lambda: False,
    )
    result = run_postprocess(edit, ["ja"])
    assert result["postprocessed"] == ["ja"]
    assert source.read_bytes() != before
    assert not {"audio", "transcribe_ja", "translate_zh"}.intersection(stages)
    edit.operation = "restore"
    run_postprocess(edit, ["ja"])
    assert source.read_bytes() == before


def test_translation_mapping_failure_is_preflighted_before_any_language_changes(
    engine, tmp_path
):
    from nassav.subtitles.postprocess import run_postprocess

    native, manifest, source = engine
    initial = TimingPipeline(
        native,
        "video",
        tmp_path,
        {"enabled": False},
        "generate",
        lambda *a: None,
        lambda: False,
    )
    initial.records = records()
    initial.segment()
    target = __import__("pathlib").Path(native.subtitle_paths("video")["en"])
    target.write_text(
        "1\n00:00:12,000 --> 00:00:24,000\nYesterday. Today.\n", encoding="utf-8"
    )
    manifest["tracks"]["en"] = {"generator": "uav", "srt_sha256": digest(target)}
    before = source.read_bytes(), target.read_bytes()
    edit = TimingPipeline(
        native, "video", tmp_path, {}, "resegment", lambda *a: None, lambda: False
    )
    with pytest.raises(ValueError, match="映射"):
        run_postprocess(edit, ["ja", "en"])
    assert (source.read_bytes(), target.read_bytes()) == before


@pytest.mark.parametrize("operation", ["realign", "optimize"])
def test_unsupported_alignment_never_falls_back_to_asr(engine, tmp_path, operation):
    from nassav.subtitles.postprocess import run_postprocess

    native, manifest, source = engine
    before = source.read_bytes()
    pipeline = TimingPipeline(
        native, "video", tmp_path, {}, operation, lambda *a: None, lambda: False
    )
    with pytest.raises(ValueError, match="獨立強制對齊"):
        run_postprocess(pipeline, ["ja"])
    assert source.read_bytes() == before


def test_multiple_languages_merge_and_restore_together(engine, tmp_path):
    from pathlib import Path
    from nassav.subtitles.postprocess import run_postprocess

    native, manifest, source = engine
    initial = TimingPipeline(
        native, "video", tmp_path, {}, "generate", lambda *a: None, lambda: False
    )
    initial.records = records()
    initial.segment()
    target = Path(native.subtitle_paths("video")["en"])
    target.write_text(
        "1\n00:00:12,000 --> 00:00:14,000\nYesterday.\n\n2\n00:00:18,000 --> 00:00:24,000\nToday.\n",
        encoding="utf-8",
    )
    manifest["tracks"]["en"] = {
        "generator": "uav",
        "srt_sha256": digest(target),
        "translation_signature": "old",
    }
    before = source.read_bytes(), target.read_bytes()
    edit = TimingPipeline(
        native,
        "video",
        tmp_path,
        {"enabled": False},
        "resegment",
        lambda *a: None,
        lambda: False,
    )
    run_postprocess(edit, ["ja", "en"])
    assert target.read_text(encoding="utf-8").count(" --> ") == 1
    assert manifest["tracks"]["en"]["translation_signature"] == ""
    edit.operation = "restore"
    run_postprocess(edit, ["ja", "en"])
    assert (source.read_bytes(), target.read_bytes()) == before


def test_cache_layer_tampering_is_rejected_before_writing(engine, tmp_path):
    from nassav.subtitles.postprocess import run_postprocess

    native, manifest, source = engine
    edit = TimingPipeline(
        native, "video", tmp_path, {}, "generate", lambda *a: None, lambda: False
    )
    edit.records = records()
    edit.segment()
    cache = json.loads(edit.cache_path.read_text(encoding="utf-8"))
    cache["records"][0]["units"][0]["start"] += 0.1
    edit.cache_path.write_text(json.dumps(cache), encoding="utf-8")
    edit.operation = "resegment"
    before = source.read_bytes()
    with pytest.raises(ValueError, match="完整性"):
        run_postprocess(edit, ["ja"])
    assert source.read_bytes() == before


@pytest.mark.parametrize("operation", ["punctuate", "reflow"])
def test_text_only_postprocess_without_timing_cache_keeps_times_and_restores(
    engine, tmp_path, operation
):
    from nassav.subtitles.postprocess import run_postprocess, cue_records

    native, manifest, source = engine
    original = source.read_bytes()
    before = [(c["start"], c["end"]) for c in cue_records(native, source)]
    pipeline = TimingPipeline(
        native, "video", tmp_path, {}, operation, lambda *a: None, lambda: False
    )
    run_postprocess(pipeline, ["ja"])
    assert [(c["start"], c["end"]) for c in cue_records(native, source)] == before
    pipeline.operation = "restore"
    run_postprocess(pipeline, ["ja"])
    assert source.read_bytes() == original

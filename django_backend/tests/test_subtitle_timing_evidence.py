"""Local transcript changes must not discard unrelated native time evidence.

Run: uv run pytest tests/test_subtitle_timing_evidence.py -q
"""

from copy import deepcopy

from nassav.subtitles.timing_evidence import (
    NativeTimingEvidenceMatcher,
    evidence_summary,
    timing_state,
)


def record(start, text):
    return {
        "start": start,
        "end": start + 2,
        "text": text,
        "alignment": "whisper-native-estimated",
        "units": [
            {"start": start, "end": start + 1, "text": text[:1]},
            {"start": start + 1, "end": start + 2, "text": text[1:]},
        ],
        "raw": {"original": True},
    }


def test_only_rewritten_cue_loses_tokens_and_raw_evidence_is_unchanged():
    native = [record(i * 3, "原文") for i in range(5)]
    before = deepcopy(native)
    cues = [{k: r[k] for k in ("start", "end", "text")} for r in native]
    cues[2]["text"] = "修正文"
    matched = NativeTimingEvidenceMatcher().match(cues, native)
    assert native == before
    assert [bool(r["units"]) for r in matched] == [True, True, False, True, True]
    assert matched[2]["text"] == "修正文"
    assert matched[2]["fallback_reason"] == "text_changed"
    assert evidence_summary(matched) == {
        "source_segments": 5,
        "token_segments": 4,
        "segment_only_segments": 1,
        "fallback_reasons": {"text_changed": 1},
        "states": {"token_aligned": 4, "estimated": 1},
    }


def test_repeated_text_at_another_time_is_not_used_for_a_changed_cue():
    native = [record(0, "原文"), record(10, "修正文")]
    result = NativeTimingEvidenceMatcher().match(
        [{"start": 0, "end": 2, "text": "修正文"}], native
    )
    assert not result[0]["units"]
    assert result[0]["fallback_reason"] == "text_changed"


def test_split_merge_requires_whole_native_tokens_and_complete_text():
    native = [record(0, "甲乙"), record(2, "丙丁")]
    result = NativeTimingEvidenceMatcher().match(
        [{"start": 0, "end": 4, "text": "甲乙丙丁"}], native
    )
    assert len(result[0]["units"]) == 4
    split = NativeTimingEvidenceMatcher().match(
        [{"start": 0, "end": 1, "text": "甲"}, {"start": 1, "end": 2, "text": "乙"}],
        native,
    )
    assert all(r["units"] for r in split)
    crossing = NativeTimingEvidenceMatcher().match(
        [{"start": 0.5, "end": 2, "text": "甲乙"}], native
    )
    assert not crossing[0]["units"]


def test_invalid_tokens_only_downgrade_their_own_cue():
    native = [record(0, "原文"), record(3, "後文")]
    native[0]["units"][0]["start"] = -1
    result = NativeTimingEvidenceMatcher().match(native, native)
    assert not result[0]["units"] and result[1]["units"]
    assert result[0]["fallback_reason"] == "missing_or_invalid_tokens"


def test_millisecond_float_noise_and_display_punctuation_preserve_evidence():
    native = [record(0.29999999999999, "原文。")]
    result = NativeTimingEvidenceMatcher().match(
        [{"start": 0.3, "end": 2.3, "text": "原文"}], native
    )
    assert result[0]["units"]


def test_ambiguous_duplicate_evidence_is_not_arbitrarily_selected():
    native = [record(0, "原文"), record(0, "原文")]
    result = NativeTimingEvidenceMatcher().match(
        [{"start": 0, "end": 2, "text": "原文"}], native
    )
    assert not result[0]["units"]
    assert result[0]["fallback_reason"] == "ambiguous_evidence"


def test_states_distinguish_native_estimates_boundary_correction_and_invalid():
    native = record(0, "原文")
    assert timing_state(native) == "token_aligned"
    native["alignment"] = "whisper-native-estimated-audio-boundary"
    assert timing_state(native) == "boundary_corrected"
    native["units"] = []
    assert timing_state(native) == "segment_aligned"
    native["end"] = -1
    assert timing_state(native) == "invalid"


def test_changed_window_mapping_and_overlap_remain_local():
    native = [record(0, "原文"), record(4, "後文")]
    native[0]["window_start"] = 0
    cues = [
        {"start": 0, "end": 2, "text": "修正"},
        {"start": 4, "end": 6, "text": "後文"},
    ]
    result = NativeTimingEvidenceMatcher().match(cues, native)
    assert result[0]["evidence_sources"][0]["window_start"] == 0
    assert timing_state(result[0]) == "estimated"
    assert timing_state(result[1]) == "token_aligned"
    native[0]["units"][1]["end"] = 5
    result = NativeTimingEvidenceMatcher().match(cues, native)
    assert not result[0]["units"] and result[1]["units"]


def test_competing_untimed_source_cannot_be_hidden_by_valid_tokens():
    native = [record(0, "原文"), dict(record(0, "別文"), units=[]), record(4, "後文")]
    result = NativeTimingEvidenceMatcher().match([native[0], native[2]], native)
    assert (
        not result[0]["units"] and result[0]["fallback_reason"] == "ambiguous_evidence"
    )
    assert result[1]["units"]


def test_cache_binding_preserves_current_dialogue_and_native_evidence():
    from nassav.subtitles.pipeline import bind_cache, cache_layers
    from nassav.subtitles.segmentation import SegmentationSettings, dialogue_text

    native = [record(0, "原文"), record(3, "舊內容")]
    cues = [
        {"start": 0, "end": 2, "text": "原文"},
        {"start": 3, "end": 5, "text": "修正文"},
    ]
    cache = {"records": native, "native_records": deepcopy(native)}
    before = deepcopy(cache)
    bound = bind_cache(cache, cues, SegmentationSettings())
    assert cache == before
    assert bound["native_records"] == native
    assert dialogue_text(bound["records"]) == dialogue_text(cues)
    assert bound["records"][0]["units"]
    assert not bound["records"][1]["units"]
    assert bound["layers"] == cache_layers(bound["records"], cues)
    assert bind_cache(bound, cues, SegmentationSettings()) == bound

"""Whisper zero-duration artifact regression; invalid timing stays invalid."""

import copy
from types import SimpleNamespace

import pytest

from nassav.subtitles.recognition import (
    without_zero_duration,
    install_whisper_timing_compatibility,
    bounded_final_end,
)


def cue(start, end, text="text"):
    def stamp(value):
        return f"00:00:{value // 1000:02d},{value % 1000:03d}"

    return {
        "offsets": {"from": start, "to": end},
        "timestamps": {"from": stamp(start), "to": stamp(end)},
        "text": text,
    }


def clean(root, duration=20.14):
    return without_zero_duration(root, duration, max_segments=100, max_text=1000)


def test_real_failure_shape_keeps_neighbors_and_original_payload():
    root = {
        "transcription": [cue(0, 8080), cue(8080, 8080, "x" * 182), cue(8080, 20100)]
    }
    snapshot = copy.deepcopy(root)
    result = clean(root)
    assert result["transcription"] == [
        root["transcription"][0],
        root["transcription"][2],
    ]
    assert root == snapshot


def test_real_tail_overrun_clamps_only_final_end_and_keeps_original_evidence():
    root = {"transcription": [cue(0, 4500), cue(4500, 8760), cue(8760, 11380, "tail")]}
    before = copy.deepcopy(root)
    result = bounded_final_end(root, 10.325)
    assert result["transcription"][-1]["offsets"] == {"from": 8760, "to": 10325}
    assert result["transcription"][-1]["text"] == "tail"
    assert (
        result["transcription"][-1]["nassav_audio_end_correction"]["original_end_ms"]
        == 11380
    )
    assert root == before


@pytest.mark.parametrize(
    "segment",
    [
        cue(10325, 11380),
        cue(-1, 11380),
        cue(8760, 14000),
        dict(cue(8760, 11380), timestamps={"from": "bad", "to": "bad"}),
    ],
)
def test_invalid_tail_cannot_bypass_bounds(segment):
    root = {"transcription": [cue(0, 4500), segment]}
    assert bounded_final_end(root, 10.325) is root


def test_short_clip_tail_overrun_clamps_when_all_speech_tokens_within_audio():
    seg = cue(0, 5360, "テスト")
    seg["tokens"] = [
        {"text": "[_BEG_]", "offsets": {"from": 0, "to": 0}},
        {"text": "テスト", "offsets": {"from": 0, "to": 3360}},
        {"text": "[_TT_268]", "offsets": {"from": 5360, "to": 5360}},
    ]
    root = {"transcription": [seg]}
    result = bounded_final_end(root, 3.36)
    assert result["transcription"][0]["offsets"] == {"from": 0, "to": 3360}
    assert result["transcription"][0]["timestamps"]["to"] == "00:00:03,360"
    assert (
        result["transcription"][0]["nassav_audio_end_correction"]["original_end_ms"]
        == 5360
    )


def test_short_clip_tail_overrun_rejected_when_speech_token_exceeds_audio():
    seg = cue(0, 5360, "テスト")
    seg["tokens"] = [
        {"text": "[_BEG_]", "offsets": {"from": 0, "to": 0}},
        {"text": "テスト", "offsets": {"from": 0, "to": 4500}},
        {"text": "[_TT_268]", "offsets": {"from": 5360, "to": 5360}},
    ]
    root = {"transcription": [seg]}
    assert bounded_final_end(root, 3.36) is root


@pytest.mark.parametrize(
    "segment",
    [
        cue(-1, -1),
        cue(21000, 21000),
        cue(8080, 8080, "\x00"),
        dict(cue(8080, 8080), timestamps={"from": "bad", "to": "bad"}),
        dict(cue(8080, 8080), offsets={"from": True, "to": True}),
        cue(8000, 8000),
        cue(8080, 8080, "x" * 1001),
    ],
)
def test_invalid_artifacts_are_not_hidden(segment):
    root = {"transcription": [cue(0, 8080), segment, cue(8080, 20100)]}
    assert clean(root) is root


def test_segment_limit_cannot_be_bypassed():
    root = {"transcription": [cue(0, 0)] * 101}
    assert clean(root) is root


def test_remaining_timing_still_passes_through_strict_parser():
    calls = []

    class Invalid(ValueError):
        pass

    def strict(root, island, duration):
        calls.append(root)
        raise Invalid("other invalid timing")

    engine = SimpleNamespace(
        _parse_whisper_cli_payload=strict,
        SubtitleError=Invalid,
        MAX_WHISPER_SEGMENTS_PER_ISLAND=100,
        MAX_WHISPER_TEXT_CHARS=1000,
    )
    install_whisper_timing_compatibility(engine)
    installed = engine._parse_whisper_cli_payload
    install_whisper_timing_compatibility(engine)
    assert installed is engine._parse_whisper_cli_payload
    root = {"transcription": [cue(0, 0), cue(500, 400)]}
    with pytest.raises(Invalid):
        installed(root, None, 1)
    assert len(calls) == 2
    assert calls[1]["transcription"] == [root["transcription"][1]]

"""Bounded PCM retry, strict native validation and token rebasing regressions."""

import copy
import wave
from types import SimpleNamespace

import pytest

from nassav.subtitles.recognition import stamp
from nassav.subtitles.recognition_recovery import (
    install_whisper_batch_recovery,
    split_invalid_window,
)


class Invalid(ValueError):
    pass


@pytest.fixture
def fixture(tmp_path):
    audio = tmp_path / "island-00229.wav"
    # Non-integral millisecond end reproduces real frame rounding boundaries.
    frames = bytes(range(256)) * 1000 + b"\x00\x01" * 3
    with wave.open(str(audio), "wb") as stream:
        stream.setparams((1, 2, 16000, 0, "NONE", "not compressed"))
        stream.writeframes(frames)

    def parse(payload, island, duration):
        previous = 0
        if payload.get("invalid"):
            raise Invalid("invalid timing")
        for cue in payload["transcription"]:
            a, b = cue["offsets"].values()
            assert 0 <= previous <= a < b <= round(duration * 1000)
            assert cue["timestamps"] == {"from": stamp(a), "to": stamp(b)}
            previous = b

    engine = SimpleNamespace(
        SubtitleError=Invalid,
        SpeechIsland=lambda a, b: (a, b),
        _check_cancel=lambda check: (
            (_ for _ in ()).throw(InterruptedError()) if check and check() else None
        ),
        MAX_WHISPER_SEGMENTS_PER_ISLAND=100,
        MAX_WHISPER_TEXT_CHARS=1000,
    )
    return engine, parse, audio, frames


def payload(duration):
    end = round(duration * 1000)
    return {
        "params": {"language": "ja", "translate": False},
        "result": {"language": "ja"},
        "nassav_asr_runtime": {"device": "cuda"},
        "transcription": [
            {
                "text": "source",
                "offsets": {"from": 0, "to": end},
                "timestamps": {"from": stamp(0), "to": stamp(end)},
                "tokens": [{"text": "source", "offsets": {"from": 0, "to": end}}],
            }
        ],
    }


def test_pcm_coverage_rebase_native_tokens_and_preserve_evidence(fixture):
    engine, parser, audio, frames = fixture
    pieces, roots = [], []

    def infer(path, duration):
        with wave.open(str(path), "rb") as stream:
            pieces.append(stream.readframes(stream.getnframes()))
        root = payload(duration)
        roots.append(copy.deepcopy(root))
        return root

    result = split_invalid_window(engine, infer, parser, audio, None)
    assert b"".join(pieces) == frames
    assert result["nassav_timing_recovery"]["parts"] == roots
    second = result["transcription"][1]
    assert second["offsets"]["from"] == result["transcription"][0]["offsets"]["to"]
    assert second["tokens"][0]["offsets"] == second["offsets"]
    assert result["nassav_asr_runtime"] == {"device": "cuda"}
    assert not list(audio.parent.glob("asr-timing-*"))


def test_bad_leaf_fails_closed_with_bounded_calls(fixture):
    engine, parser, audio, _ = fixture
    calls = []

    def infer(path, duration):
        calls.append(duration)
        return {"invalid": True}

    with pytest.raises(Invalid):
        split_invalid_window(engine, infer, parser, audio, None)
    assert len(calls) == 2
    assert not list(audio.parent.glob("asr-timing-*"))


def test_valid_sibling_is_not_redecoded_when_second_half_needs_split(fixture):
    engine, parser, audio, _ = fixture
    calls = []

    def infer(path, duration):
        calls.append(path.name)
        return {"invalid": True} if len(calls) == 2 else payload(duration)

    result = split_invalid_window(engine, infer, parser, audio, None)
    assert len(calls) == 4
    assert len(result["transcription"]) == 3


def test_cancellation_never_redecodes_or_publishes(fixture):
    engine, parser, audio, _ = fixture
    with pytest.raises(InterruptedError):
        split_invalid_window(
            engine, lambda *a: pytest.fail("inferred"), parser, audio, lambda: True
        )


def test_bad_token_evidence_is_discarded_without_fabrication(fixture):
    engine, parser, audio, _ = fixture

    def infer(path, duration):
        root = payload(duration)
        root["transcription"][0]["tokens"][0]["offsets"] = None
        return root

    result = split_invalid_window(engine, infer, parser, audio, None)
    assert all(not cue["tokens"] for cue in result["transcription"])


def test_special_tokens_do_not_discard_valid_native_word_times(fixture):
    engine, parser, audio, _ = fixture

    def infer(path, duration):
        root = payload(duration)
        root["transcription"][0]["tokens"].insert(
            0, {"text": "[_BEG_]", "offsets": {"from": -1, "to": -1}}
        )
        return root

    result = split_invalid_window(engine, infer, parser, audio, None)
    assert all(len(cue["tokens"]) == 1 for cue in result["transcription"])


def test_mixed_device_never_claims_all_cuda(fixture):
    engine, parser, audio, _ = fixture
    calls = []

    def infer(path, duration):
        root = payload(duration)
        if calls:
            root["nassav_asr_runtime"] = {"device": "cpu"}
        calls.append(path)
        return root

    result = split_invalid_window(engine, infer, parser, audio, None)
    assert result["nassav_asr_runtime"]["device"] == "cpu"


def test_batch_retries_only_bad_window_then_reuses_verified_checkpoint(fixture):
    engine, parser, audio, _ = fixture
    root = audio.parent
    model, exe = root / "model.bin", root / "whisper.exe"
    model.write_bytes(b"model")
    exe.write_bytes(b"exe")
    good = root / "island-00230.wav"
    good.write_bytes(audio.read_bytes()[:-2] + b"\x03\x04")
    calls = []

    def duration(path):
        with wave.open(str(path), "rb") as stream:
            return stream.getnframes(), stream.getnframes() / stream.getframerate()

    def batch(exe, model, work, names, index, cancelled, **kwargs):
        calls.append(list(names))
        return [
            {"invalid": True}
            if name == audio.name
            else payload(duration(root / work / name)[1])
            for name in names
        ]

    engine._parse_whisper_cli_payload = parser
    engine._run_whisper_cli_batch = batch
    engine._whisper_cli_batch_args = lambda *a: [str(exe), "-ojf"]
    engine._validate_pcm16_wav = duration
    engine._atomic_write_text = lambda path, text: type(audio)(path).write_text(
        text, encoding="utf-8"
    )
    engine._nassav_checkpoint_events = []
    install_whisper_batch_recovery(engine, root / "cache")

    def invoke():
        return engine._run_whisper_cli_batch(
            str(exe), str(model), str(root), [audio.name, good.name], 0, None
        )

    first = invoke()
    assert len(calls) == 4
    assert calls[1] == [audio.name]
    assert [
        e
        for e in engine._nassav_checkpoint_events
        if e["phase"] == "timing_subdivision"
    ]
    calls.clear()
    assert invoke() == first
    assert not calls

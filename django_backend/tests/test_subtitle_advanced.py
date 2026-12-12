"""Advanced model choices, bounded ASR repair, review and management contracts."""

import contextlib
import hashlib
import json
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch

import pytest

from nassav.subtitle_models import SubtitleJob
from nassav.subtitles.advanced import (
    LARGE_SHA256,
    LARGE_SIZE,
    repair_japanese,
    suspicious_indices,
)
from nassav.subtitles.metrics import character_error_rate
from nassav.subtitles.translation import LARGE_MODEL, OllamaTranslationProvider


def test_suspicious_selection_is_bounded_by_actual_text_and_timing():
    cues = [
        SimpleNamespace(text="こんにちは。", timing="00:00:00,000 --> 00:00:03,000"),
        SimpleNamespace(text="あいう" * 5, timing="00:00:04,000 --> 00:00:06,000"),
    ]
    assert suspicious_indices(cues) == [(1, 4.0, 6.0)]
    assert len(LARGE_SHA256) == 64 and LARGE_SIZE == 1081140203


def test_manual_japanese_is_never_repaired(tmp_path):
    original = tmp_path / "sample.ja.srt"
    original.write_text("manually imported", encoding="utf-8")
    engine = SimpleNamespace(
        subtitle_paths=lambda video: {"ja": str(original)},
        _subtitle_provenance_path=lambda video: "manifest",
        _load_subtitle_provenance=lambda path: {"tracks": {}},
    )
    assert repair_japanese(engine, "video", lambda *args: None, lambda: False)[
        "skipped_manual"
    ]
    assert original.read_text() == "manually imported"


def test_repair_preserves_original_cue_id_and_timing(tmp_path, monkeypatch):
    from nassav.subtitles import advanced

    original = tmp_path / "sample.ja.srt"
    original.write_text("original generated subtitle", encoding="utf-8")
    manifest = {
        "tracks": {
            "ja": {
                "generator": "uav",
                "srt_sha256": hashlib.sha256(original.read_bytes()).hexdigest(),
            },
            "en": {"translation_signature": "old"},
        }
    }
    original_cue = SimpleNamespace(
        index="7", timing="00:00:04,000 --> 00:00:06,000", text="あいう" * 5
    )

    def generate(video, mode, **kwargs):
        Path(video).with_suffix(".ja.srt").write_text("corrected", encoding="utf-8")

    saved = []
    engine = SimpleNamespace(
        subtitle_paths=lambda video: {"ja": str(original)},
        _subtitle_provenance_path=lambda video: "manifest",
        _load_subtitle_provenance=lambda path: manifest,
        parse_srt=lambda text: (
            [original_cue]
            if text.startswith("original")
            else [SimpleNamespace(text="正しい字幕")]
        ),
        _recognition_profile_scope=lambda profile: contextlib.nullcontext(),
        RECOGNITION_PROFILES={"extreme": "large"},
        locate_ffmpeg=lambda: "ffmpeg",
        generate_subtitles=generate,
        SrtCue=lambda index, timing, text: SimpleNamespace(
            index=index, timing=timing, text=text
        ),
        render_srt=lambda cues: f"{cues[0].index}\n{cues[0].timing}\n{cues[0].text}",
        _atomic_write_text=lambda path, text: Path(path).write_text(
            text, encoding="utf-8"
        ),
        _save_subtitle_provenance=lambda path, value: saved.append(value),
    )

    class Process:
        returncode = 0

        def poll(self):
            return 0

    monkeypatch.setattr(advanced.subprocess, "Popen", lambda *args, **kwargs: Process())
    result = repair_japanese(engine, "video", lambda *args: None, lambda: False)
    assert result["repaired"] == 1
    assert "7\n00:00:04,000 --> 00:00:06,000" in original.read_text(encoding="utf-8")
    assert manifest["tracks"]["en"]["translation_signature"] == ""
    assert saved


def test_second_pass_uses_source_and_separates_cache(tmp_path, monkeypatch):
    provider = OllamaTranslationProvider(
        tmp_path, identity="test", model=LARGE_MODEL, refine=True
    )
    prompts = []
    replies = iter(["初譯", "校正譯文"])

    def respond(prompt, cancelled):
        prompts.append(prompt)
        return next(replies)

    monkeypatch.setattr(provider, "request", respond)
    assert (
        provider.translate_one("日文原句", ["背景"], "zh-TW", lambda: False)
        == "校正譯文"
    )
    assert "[Source Text]\n日文原句" in prompts[1]
    plain = OllamaTranslationProvider(
        tmp_path, identity="test", model=LARGE_MODEL, refine=False
    )
    assert plain.cache_key("x", [], "ja", "zh-TW") != provider.cache_key(
        "x", [], "ja", "zh-TW"
    )


def test_reference_cer_is_real_and_bounded():
    assert character_error_rate("abc", "abc") == 0
    assert character_error_rate("abc", "adc") == pytest.approx(1 / 3)
    assert character_error_rate("Ａ Ｂ", "AB") == 0
    assert character_error_rate("", "nonempty") is None
    assert character_error_rate("a" * 6000, "b" * 6000) is None


@pytest.mark.parametrize(
    "content", ["<|eos|>", "譯文<｜hy_User｜>", "```json", "00:00:01"]
)
def test_control_tokens_and_structure_are_rejected(tmp_path, content):
    class Response:
        def __enter__(self):
            return self

        def __exit__(self, *args):
            pass

        def raise_for_status(self):
            pass

        def iter_lines(self):
            yield json.dumps({"message": {"content": content}, "done": True}).encode()

    session = SimpleNamespace(post=lambda *args, **kwargs: Response())
    provider = OllamaTranslationProvider(tmp_path, identity="test", session=session)
    with pytest.raises(ValueError, match="無效字幕"):
        provider.translate_one("原文", [], "zh-TW", lambda: False)


def test_stream_cancel_closes_response(tmp_path):
    closed = []

    class Response:
        def __enter__(self):
            return self

        def __exit__(self, *args):
            closed.append(True)

        def raise_for_status(self):
            pass

        def iter_lines(self):
            yield b'{"message":{"content":"x"}}'

    session = SimpleNamespace(post=lambda *args, **kwargs: Response())
    provider = OllamaTranslationProvider(tmp_path, identity="test", session=session)
    checks = []

    def cancelled():
        checks.append(True)
        return len(checks) > 1

    with pytest.raises(InterruptedError):
        provider.translate_one("原文", [], "zh-TW", cancelled)
    assert closed


def test_model_sizes_have_separate_official_templates():
    from nassav.subtitles.catalog import CHAT_TEMPLATE, CHAT_TEMPLATE_7B

    assert "<｜hy_User｜>" in CHAT_TEMPLATE
    assert "<|extra_0|>" in CHAT_TEMPLATE_7B
    assert CHAT_TEMPLATE != CHAT_TEMPLATE_7B


@pytest.mark.django_db
def test_model_api_whitelist_enqueue_and_cancel(
    client, django_capture_on_commit_callbacks
):
    with (
        patch("nassav.subtitle_model_views.UAVEngine.available", return_value=True),
        patch("nassav.subtitle_tasks.generate_subtitles_task.apply_async"),
    ):
        with django_capture_on_commit_callbacks(execute=True):
            response = client.post(
                "/nassav/api/subtitle-models",
                {"model": "extreme"},
                content_type="application/json",
            )
        assert response.status_code == 202
        assert SubtitleJob.objects.get(pk="model:extreme").mode == "prepare"
        assert (
            client.delete(
                "/nassav/api/subtitle-models",
                json.dumps({"model": "extreme"}),
                content_type="application/json",
            ).status_code
            == 200
        )
        assert SubtitleJob.objects.get(pk="model:extreme").state == "cancelled"
    for model in ("https://example.com/model", "../model", [], "unknown"):
        assert (
            client.post(
                "/nassav/api/subtitle-models",
                {"model": model},
                content_type="application/json",
            ).status_code
            == 400
        )


@pytest.mark.django_db
def test_advanced_job_options_are_durable(django_capture_on_commit_callbacks):
    from nassav.subtitles.service import enqueue, serialize

    with patch("nassav.subtitle_tasks.generate_subtitles_task.apply_async"):
        with django_capture_on_commit_callbacks(execute=True):
            job = enqueue("QA-ADVANCED", "zh", "extreme", "hy-mt3-7b", True, True, True)
    result = serialize(job)
    assert result["quality"] == "extreme" and result["refine"] and result["rerecognize"]
    with pytest.raises(ValueError):
        enqueue("QA-BAD", "ja", "auto", "local", True, True)

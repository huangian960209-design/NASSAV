"""Stage identities, cancellation and reuse within the existing SQLite table.

Run: uv run pytest tests/test_subtitle_translation_recovery.py -q
"""

import sqlite3

import pytest

from nassav.subtitles.translation import (
    INFERENCE_OPTIONS,
    REPEAT_RECOVERY_PROMPT,
    OllamaTranslationProvider,
    TranslationRepeatLimitError,
)


def provider(tmp_path):
    return OllamaTranslationProvider(tmp_path, identity="same-model", refine=True)


def test_repeat_recovery_has_separate_cache_and_review_resumes(tmp_path):
    item = provider(tmp_path)
    calls = []
    options = dict(INFERENCE_OPTIONS)

    def request(prompt, check):
        calls.append(prompt)
        if prompt.startswith("Translate the Japanese"):
            raise InterruptedError()
        if prompt.startswith("[Background Information]"):
            raise TranslationRepeatLimitError()
        return "自然發聲"

    item.request = request
    with pytest.raises(InterruptedError):
        run(item)
    assert len(calls) == 3
    assert item.report()["repeat_retries"] == 1
    with sqlite3.connect(item.cache_path) as cache:
        assert cache.execute("SELECT count(*) FROM translations").fetchone()[0] == 1
    resumed = provider(tmp_path)
    reviews = []

    def review(prompt, check):
        reviews.append(prompt)
        assert prompt.startswith("Translate the Japanese")
        assert "[Draft]\n自然發聲" in prompt
        return "完整校正"

    resumed.request = review
    assert run(resumed) == ["完整校正"]
    assert len(reviews) == 1
    assert resumed.report()["draft_hits"] == 1
    assert resumed.report()["repeat_recovery_hits"] == 1
    assert INFERENCE_OPTIONS == options


def test_repeating_recovery_is_bounded_and_does_not_cache_partial_output(tmp_path):
    item = provider(tmp_path)
    calls = []

    def request(prompt, check):
        calls.append(prompt)
        raise TranslationRepeatLimitError()

    item.request = request
    with pytest.raises(TranslationRepeatLimitError):
        run(item)
    assert len(calls) == 2
    import json

    diagnostic = list((tmp_path / "translation-errors").glob("*.json"))
    assert len(diagnostic) == 1
    assert json.loads(diagnostic[0].read_text(encoding="utf-8"))["text"] == "原文"
    with sqlite3.connect(item.cache_path) as cache:
        assert cache.execute("SELECT count(*) FROM translations").fetchone()[0] == 0


@pytest.mark.parametrize("text", ["あ" * 161, "あ" * 10 + "言葉"])
def test_only_pure_sustained_vocalization_is_compact_in_recovery(tmp_path, text):
    item = provider(tmp_path)
    prompt = "[Source Text]\n" + text
    calls = []

    def request(value, check):
        calls.append(value)
        if len(calls) == 1:
            assert value == prompt
            raise TranslationRepeatLimitError()
        if text == "あ" * 161:
            assert value.endswith("\nあー")
            assert text not in value
        else:
            assert value.endswith("\n" + text)
        return "Ah"

    item.request = request
    assert item.stage_result("draft", prompt, text, [], "en", lambda: False) == "Ah"
    item.request = lambda *a: pytest.fail("completed recovery was recomputed")
    assert item.stage_result("draft", prompt, text, [], "en", lambda: False) == "Ah"
    assert item.report()["repeat_recovery_hits"] == 1


@pytest.mark.parametrize("legacy_vocal_prompt", [False, True])
def test_previous_recovery_prompt_cache_remains_readable(tmp_path, legacy_vocal_prompt):
    import hashlib
    import json

    item = provider(tmp_path)
    text = "あ" * 161
    prompt = "[Source Text]\n" + text
    old_recovery = prompt + REPEAT_RECOVERY_PROMPT
    if legacy_vocal_prompt:
        old_recovery = (
            "[Source Text]\nあー"
            + REPEAT_RECOVERY_PROMPT
            + "\nThe source is one continuous open-vowel vocalization. "
            "Express it briefly as one natural interjection, preserving its tone."
        )
    key = (
        "draft-v1:"
        + hashlib.sha256(
            json.dumps(
                [
                    item.cache_key(text, [], "ja", "en"),
                    INFERENCE_OPTIONS,
                    old_recovery,
                ],
                ensure_ascii=False,
            ).encode()
        ).hexdigest()
    )
    with item.cache() as cache:
        cache.execute("INSERT INTO translations VALUES (?, ?)", (key, "Ah"))
    item.request = lambda *a: pytest.fail("existing recovery draft was recomputed")
    assert item.stage_result("draft", prompt, text, [], "en", lambda: False) == "Ah"
    assert item.report()["repeat_recovery_hits"] == 1


@pytest.mark.parametrize("target", ["en", "zh-TW"])
@pytest.mark.parametrize("phase", ["draft", "refine"])
def test_normal_dialogue_recovery_preserves_source_context_and_review(
    tmp_path, target, phase
):
    item = provider(tmp_path)
    text = "お酒も持ってきてるしね"
    neighbors = ["前文一", "前文二", "後文一", "後文二"]
    prompt = "[Draft]\n校正前譯文\n[Source Text]\n" + text
    calls = []
    options = dict(INFERENCE_OPTIONS)

    def request(value, check):
        calls.append(value)
        if len(calls) == 1:
            assert value == prompt
            raise TranslationRepeatLimitError()
        assert text in value
        assert all(neighbor in value for neighbor in neighbors)
        assert ("校正前譯文" in value) == (phase == "refine")
        assert ("繁體中文" if target == "zh-TW" else "English") in value
        return "酒也帶過來了呢"

    item.request = request
    assert item.stage_result(phase, prompt, text, neighbors, target, lambda: False)
    assert len(calls) == 2
    assert INFERENCE_OPTIONS == options


@pytest.mark.parametrize("error", [ValueError("invalid"), InterruptedError("cancel")])
def test_other_failures_are_not_retried(tmp_path, error):
    item = provider(tmp_path)
    calls = []

    def request(prompt, check):
        calls.append(prompt)
        raise error

    item.request = request
    with pytest.raises(type(error)):
        run(item)
    assert len(calls) == 1


def test_stream_repeat_error_does_not_accept_received_tokens(tmp_path):
    import json
    from types import SimpleNamespace

    class Response:
        def __enter__(self):
            return self

        def __exit__(self, *args):
            return False

        def raise_for_status(self):
            pass

        def iter_lines(self):
            yield json.dumps({"message": {"content": "unfinished"}}).encode()
            yield json.dumps(
                {"error": "prediction aborted, token repeat limit reached"}
            ).encode()

    item = OllamaTranslationProvider(
        tmp_path,
        identity="same-model",
        session=SimpleNamespace(post=lambda *a, **kw: Response()),
    )
    with pytest.raises(TranslationRepeatLimitError):
        item.request("prompt", lambda: False)
    assert item.report()["http_completed"] == 0


def run(item):
    return item.translate(["原文"], "ja", "zh-TW", lambda *a: None, lambda: False)


def test_cancel_during_refinement_preserves_draft_and_only_retries_review(tmp_path):
    item = provider(tmp_path)
    calls = []

    def request(prompt, cancelled):
        calls.append(prompt)
        if prompt.startswith("Translate the Japanese"):
            raise InterruptedError("cancelled")
        return "完整初稿"

    item.request = request
    with pytest.raises(InterruptedError):
        run(item)
    assert len(calls) == 2
    resumed = provider(tmp_path)
    resumed.request = lambda prompt, check: (
        "完整校正"
        if "[Draft]\n完整初稿" in prompt
        else pytest.fail("draft was recomputed")
    )
    assert run(resumed) == ["完整校正"]
    assert resumed.report()["draft_hits"] == 1
    assert resumed.report()["refine_requests"] == 1
    with sqlite3.connect(item.cache_path) as cache:
        assert len(cache.execute("PRAGMA table_info(translations)").fetchall()) == 2


def test_exit_after_review_commit_before_final_publish_resumes_without_inference(
    tmp_path,
):
    item = provider(tmp_path)
    item.request = lambda prompt, check: "完整譯文"
    stage = item.stage_result

    def exit_after_commit(phase, *args):
        result = stage(phase, *args)
        if phase == "refine":
            raise SystemExit(91)
        return result

    item.stage_result = exit_after_commit
    with pytest.raises(SystemExit):
        run(item)
    resumed = provider(tmp_path)
    resumed.request = lambda *args: pytest.fail("completed stage was recomputed")
    assert run(resumed) == ["完整譯文"]
    assert resumed.report()["draft_hits"] == resumed.report()["refine_hits"] == 1


def test_invalid_final_row_is_revalidated_without_repeating_valid_stages(tmp_path):
    item = provider(tmp_path)
    item.request = lambda *args: "完整譯文"
    assert run(item) == ["完整譯文"]
    key = item.cache_key("原文", [], "ja", "zh-TW")
    with sqlite3.connect(item.cache_path) as cache:
        cache.execute("UPDATE translations SET text=? WHERE key=?", ("```invalid", key))
    resumed = provider(tmp_path)
    resumed.request = lambda *a: pytest.fail("valid stage was recomputed")
    assert run(resumed) == ["完整譯文"]
    assert resumed.report()["invalid_cache_rows"] == 1


def test_legacy_complete_final_row_keeps_original_identity(tmp_path):
    item = provider(tmp_path)
    with item.cache() as cache:
        cache.execute(
            "INSERT INTO translations VALUES (?, ?)",
            (item.cache_key("原文", [], "ja", "zh-TW"), "舊版完整校正"),
        )
    item.request = lambda *a: pytest.fail("legacy final row should remain reusable")
    assert run(item) == ["舊版完整校正"]
    assert item.report()["final_hits"] == 1


def test_review_identity_contains_exact_draft(tmp_path):
    item = provider(tmp_path)
    item.request = lambda *a: "舊初稿"
    run(item)
    with item.cache() as cache:
        cache.execute("DELETE FROM translations WHERE key NOT LIKE '%-v1:%'")
        cache.execute(
            "UPDATE translations SET text='新初稿' WHERE key LIKE 'draft-v1:%'"
        )
    resumed = provider(tmp_path)
    resumed.request = lambda prompt, check: (
        "新校正"
        if "[Draft]\n新初稿" in prompt
        else pytest.fail("wrong stage dependency")
    )
    assert run(resumed) == ["新校正"]
    assert resumed.report()["refine_requests"] == 1


def test_stage_commit_survives_outer_rollback_and_keeps_full_durability(tmp_path):
    item = provider(tmp_path)
    item.request = lambda *args: "完整初稿"
    with pytest.raises(InterruptedError):
        with item.cache() as outer:
            assert outer.execute("PRAGMA synchronous").fetchone()[0] == 2
            item.stage_result(
                "draft", "fixed source prompt", "原文", [], "zh-TW", lambda: False
            )
            raise InterruptedError()
    resumed = provider(tmp_path)
    resumed.request = lambda *args: pytest.fail("committed draft must survive rollback")
    assert (
        resumed.stage_result(
            "draft", "fixed source prompt", "原文", [], "zh-TW", lambda: False
        )
        == "完整初稿"
    )

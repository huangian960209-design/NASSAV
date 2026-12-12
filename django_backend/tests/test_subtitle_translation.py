"""Context isolation, cancellation and one-output-per-cue without GPU dependencies."""

import pytest

from nassav.subtitles.translation import OllamaTranslationProvider


class FakeProvider(OllamaTranslationProvider):
    calls = 0

    def translate_one(self, text, neighbors, target, cancelled):
        self.calls += 1
        return f"譯文 {text}"


def test_cache_preserves_cue_count_and_separates_context_and_model(tmp_path):
    provider = FakeProvider(tmp_path, identity="model-v1")
    progress = []
    texts = ["こんにちは", "帰っていい？", "どうぞ"]
    result = provider.translate(texts, "ja", "zh-TW", progress.append, lambda: False)
    assert len(result) == len(texts)
    assert progress[-1] == 100
    provider.translate(texts, "ja", "zh-TW", progress.append, lambda: False)
    assert provider.calls == 3
    provider.translate(
        ["別の背景", *texts[1:]], "ja", "zh-TW", progress.append, lambda: False
    )
    assert provider.calls > 3
    other = FakeProvider(tmp_path, identity="model-v2")
    assert other.cache_key("x", [], "ja", "zh-TW") != provider.cache_key(
        "x", [], "ja", "zh-TW"
    )
    assert other.cache_key("x", [], "ja", "en") != other.cache_key(
        "x", [], "ja", "zh-TW"
    )


def test_cancel_does_not_compute_or_cache(tmp_path):
    provider = FakeProvider(tmp_path, identity="v1")
    with pytest.raises(InterruptedError):
        provider.translate(["日文"], "ja", "zh-TW", lambda percent: None, lambda: True)
    assert provider.calls == 0


def test_context_can_be_disabled(tmp_path):
    provider = FakeProvider(tmp_path, identity="v1", context=False)
    provider.translate(
        ["前文", "原文"], "ja", "en", lambda percent: None, lambda: False
    )
    count = provider.calls
    provider.translate(
        ["別的前文", "原文"], "ja", "en", lambda percent: None, lambda: False
    )
    assert provider.calls == count + 1

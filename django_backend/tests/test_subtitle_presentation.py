import pytest

from nassav.subtitles.presentation import (
    SubtitlePunctuationNormalizer,
    finish_cues,
    semantic_lines,
)
from nassav.subtitles.segmentation import SegmentationSettings


@pytest.mark.parametrize(
    "source,expected",
    [
        ("那傢伙啊，就是出氣筒。", "那傢伙啊，就是出氣筒"),
        ("真的嗎？不是吧！……", "真的嗎？不是吧！……"),
        ("價格 3.14。", "價格 3.14"),
        ("Visit https://example.com/a. Next.", "Visit https://example.com/a Next"),
        ("Dr. Smith lives in the U.S.A.", "Dr. Smith lives in the U.S.A."),
        ("真的，」", "真的」"),
        ("Hello...", "Hello..."),
        ("，在學校裡，\n\n，那傢伙嗎？？", "在學校裡\n那傢伙嗎？"),
        ("嗯，好的。", "嗯 好的"),
        ("好，好，好。", "好 好 好"),
        ("不，不是這樣的。", "不 不是這樣的"),
        ("那個啊，你知道嗎？", "那個啊 你知道嗎？"),
    ],
)
def test_punctuation_protects_non_sentence_dots(source, expected):
    assert SubtitlePunctuationNormalizer().normalize(source) == expected


def test_reflow_uses_safe_clause_boundaries_and_preserves_words():
    source = "他們一直把那個傢伙，當成出氣筒真的太過分了"
    result = semantic_lines(source)
    assert "傢\n伙" not in result
    assert result.replace("\n", "") == source
    assert len(result.splitlines()) == 2
    assert len(result.splitlines()[-1]) >= 4
    continuous = "他們一直把那個傢伙當成出氣筒真的太過分了"
    assert semantic_lines(continuous) == continuous


def test_text_only_finishing_keeps_times_and_input():
    source = [{"start": 12.3, "end": 18.9, "text": "那傢伙啊，就是出氣筒。"}]
    result = finish_cues(source, SegmentationSettings())
    assert (result[0]["start"], result[0]["end"]) == (12.3, 18.9)
    assert source[0]["text"].endswith("。")
    assert not result[0]["text"].endswith("。")

"""Audio-bound subtitle segmentation; display targets never invent timestamps."""

import math
import re
from abc import ABC, abstractmethod
from dataclasses import asdict, dataclass

from .alignment import checked_units, number


@dataclass(frozen=True)
class SegmentationSettings:
    enabled: bool = True
    line_chars: int = 18
    max_lines: int = 2
    max_seconds: float = 4.5
    min_seconds: float = 0.8
    chars_per_second: float = 9.0
    pause_ms: int = 300
    target_chars: int = 16
    max_chars: int = 32

    @classmethod
    def parse(cls, value=None):
        if value is None:
            return cls()
        if not isinstance(value, dict) or set(value) - set(asdict(cls())):
            raise ValueError("智慧斷句設定無效")
        result = cls(**value)
        if not isinstance(result.enabled, bool):
            raise ValueError("智慧斷句開關無效")
        for name, low, high, integer in (
            ("line_chars", 8, 60, True),
            ("max_lines", 1, 3, True),
            ("target_chars", 8, 32, True),
            ("max_chars", 16, 120, True),
            ("max_seconds", 1, 20, False),
            ("min_seconds", 0.1, 3, False),
            ("chars_per_second", 3, 30, False),
            ("pause_ms", 100, 2000, True),
        ):
            number = getattr(result, name)
            if (
                isinstance(number, bool)
                or not isinstance(number, int if integer else (int, float))
                or not math.isfinite(number)
                or not low <= number <= high
            ):
                raise ValueError(f"智慧斷句參數 {name} 無效")
        if result.min_seconds > result.max_seconds:
            raise ValueError("最短時間不可超過最長時間")
        if result.target_chars > result.max_chars:
            raise ValueError("目標字數不可超過單段字數上限")
        return result


class Segmenter(ABC):
    @abstractmethod
    def segment(self, records):
        """Return text and absolute audio ranges without dropping source text."""


class SubtitleSegmenter(Segmenter):
    def __init__(self, settings=None):
        self.settings = settings or SegmentationSettings()

    def segment(self, records):
        result = []
        for record in records:
            units = checked_units(
                record.get("units") or [],
                record["text"],
                record["start"],
                record["end"],
            )
            if not self.settings.enabled or not units:
                result.extend(
                    record.get("segments")
                    or [{k: record[k] for k in ("start", "end", "text")}]
                )
                continue
            # A cache or native token stream must reconstruct the entire transcript.
            if (
                "".join(unit["text"] for unit in units).strip()
                != record["text"].strip()
            ):
                raise ValueError("時間戳文字與來源對話不一致")
            begin = 0
            for index, unit in enumerate(units):
                final = index == len(units) - 1
                following = None if final else units[index + 1]
                text = "".join(item["text"] for item in units[begin : index + 1])
                group_end = max(item["end"] for item in units[begin : index + 1])
                elapsed = group_end - units[begin]["start"]
                boundary = final or self._boundary(
                    dict(unit, end=group_end), following, text, elapsed
                )
                if not boundary:
                    continue
                result.append(
                    {"start": units[begin]["start"], "end": group_end, "text": text}
                )
                begin = index + 1
        return result

    def _boundary(self, unit, following, text, elapsed):
        if unit["end"] > following["start"] or elapsed < self.settings.min_seconds:
            return False
        # Avoid splitting decimals, names, identifiers, or a Japanese negation.
        left, right = unit["text"].rstrip(), following["text"].lstrip()
        if not left or not right or (left[-1].isdigit() and right[0].isdigit()):
            return False
        # Timed punctuation still belongs to the preceding dialogue. Splitting
        # before it can create a punctuation-only cue with different display
        # normalization, even though every source token was retained.
        if not any(character.isalnum() for character in right):
            return False
        if re.match(r"(?:ない|なかった|ません|んで|ずに)", right):
            return False
        pause = following["start"] - unit["end"] >= self.settings.pause_ms / 1000
        speaker = unit.get("speaker") and following.get("speaker") != unit["speaker"]
        sentence = left[-1] in "。！？!?"
        if pause or speaker or sentence:
            return True
        pressure = (
            elapsed >= self.settings.max_seconds
            or len(text.strip()) >= self.settings.target_chars
            or len(text.strip()) / max(elapsed, 0.001) > self.settings.chars_per_second
            or len(text.strip()) >= self.settings.line_chars * self.settings.max_lines
        )
        # Prefer punctuation / explicit word boundaries over arbitrary token cuts.
        clause = (
            left[-1] in "、,，;；:："
            or unit["text"].endswith(" ")
            or following["text"].startswith(" ")
        )
        return pressure and clause


def dialogue_text(cues):
    """Shared dialogue comparison, allowing only existing display normalization."""
    from .presentation import SubtitlePunctuationNormalizer

    return re.sub(
        r"[\s，,]",
        "",
        "".join(SubtitlePunctuationNormalizer().normalize(c["text"]) for c in cues),
    )


class TimingValidator(ABC):
    @abstractmethod
    def validate(self, cues, *, duration=None, source=None):
        """Separate structural failures from readability warnings."""


class SubtitleTimingValidator(TimingValidator):
    def __init__(self, settings=None):
        self.settings = settings or SegmentationSettings()

    def validate(self, cues, *, duration=None, source=None):
        warnings = {"long": 0, "short": 0, "fast": 0, "wide": 0}
        previous = 0
        for cue in cues:
            start, end = cue["start"], cue["end"]
            if (
                not all(number(v) for v in (start, end))
                or start < previous
                or end <= start
                or (duration is not None and end > duration + 0.001)
            ):
                raise ValueError("字幕時間軸無效、重疊或超出影片範圍")
            previous = end
            seconds = end - start
            count = len(re.sub(r"\s", "", cue["text"]))
            warnings["long"] += seconds > self.settings.max_seconds
            warnings["short"] += seconds < self.settings.min_seconds
            warnings["fast"] += count / seconds > self.settings.chars_per_second
            warnings["wide"] += count > min(
                self.settings.max_chars,
                self.settings.line_chars * self.settings.max_lines,
            )
        if source is not None:
            if dialogue_text(cues) != dialogue_text(source):
                raise ValueError("字幕分段遺失或更改來源對話")
        return {"cues": len(cues), "warnings": warnings}

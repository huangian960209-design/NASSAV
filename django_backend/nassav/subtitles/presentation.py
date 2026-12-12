"""Text-only subtitle finishing; never derive or alter audio timestamps."""

import re
from abc import ABC, abstractmethod


class TextFinisher(ABC):
    @abstractmethod
    def normalize(self, text):
        """Preserve dialogue and non-sentence uses of punctuation."""


class SubtitlePunctuationNormalizer(TextFinisher):
    def normalize(self, text):
        # Protect decimals, domains, URLs, abbreviations and ASCII ellipses first.
        pattern = r"https?://[^\s，。！？]+|www\.[^\s，。！？]+|(?:[A-Za-z]\.){2,}|\b(?:Mr|Mrs|Ms|Dr|Prof|etc|vs)\.|[A-Za-z0-9_]+(?:[.．][A-Za-z0-9_]+)+|\d+(?:[.．]\d+)+|\.{2,}"
        protected = []

        def save(match):
            value = match.group()
            if value.startswith(("http", "www.")):
                value = value.rstrip(".．")
            protected.append(value)
            return f"\ue000{len(protected) - 1}\ue001"

        result = re.sub(pattern, save, text)
        result = re.sub(r"[。．.]", "", result)
        result = re.sub(r"([，,！？!?、])\1+", r"\1", result)
        lines = []
        for line in result.splitlines():
            line = re.sub(r"[ \t]+", " ", line).strip()
            line = re.sub(r"^[，,]+\s*", "", line)
            line = re.sub(r"[，,]+(?=\s*[」』”’\"']*\s*$)", "", line)
            # Conservative discourse-pause rules; semantic commas elsewhere stay.
            if len(line) <= 18:
                line = re.sub(r"(?<=[嗯好不])[，,](?=[\u3400-\u9fff])", " ", line)
                line = re.sub(r"^(那個啊)[，,]\s*", r"\1 ", line)
            if line:
                lines.append(line)
        result = "\n".join(lines)
        for index, value in enumerate(protected):
            result = result.replace(f"\ue000{index}\ue001", value)
        return result.strip() or text.strip()


def semantic_lines(text, line_chars=18, max_lines=2):
    text = re.sub(r"\s+", " ", text).strip()
    if len(text) <= line_chars or max_lines < 2:
        return text
    protected = [
        m.span() for m in re.finditer(r"https?://\S+|www\.\S+|\b\w+(?:\.\w+)+", text)
    ]
    candidates = [
        m.end()
        for m in re.finditer(r"[，、！？!?；;：:]|\s+", text)
        if not any(a < m.end() < b for a, b in protected)
    ]
    if not candidates:
        return text  # No dictionary/semantic evidence: do not split a Chinese word.

    def score(at):
        left, right = text[:at].strip(), text[at:].strip()
        return (
            max(0, len(left) - line_chars) ** 2
            + max(0, len(right) - line_chars) ** 2
            + (100 if len(right) < 4 else 0)
            + abs(len(left) - len(right))
        )

    valid = [at for at in candidates if text[:at].strip() and text[at:].strip()]
    if not valid:
        return text
    at = min(valid, key=score)
    return text[:at].strip() + "\n" + text[at:].strip()


def finish_cues(cues, settings, *, punctuation=True, reflow=True):
    result = []
    normalizer = SubtitlePunctuationNormalizer()
    for cue in cues:
        text = cue["text"]
        if reflow:
            text = semantic_lines(text, settings.line_chars, settings.max_lines)
        if punctuation:
            text = normalizer.normalize(text)
        result.append(dict(cue, text=text))
    return result

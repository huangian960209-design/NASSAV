"""Bounded reference-based metrics; never invent translation quality scores."""

import re
import unicodedata


def normalize_text(text):
    return re.sub(r"\s+", "", unicodedata.normalize("NFKC", text))


def character_error_rate(reference, hypothesis):
    reference, hypothesis = normalize_text(reference), normalize_text(hypothesis)
    if not reference:
        return 0.0 if not hypothesis else None
    if len(reference) * len(hypothesis) > 25_000_000:
        return None
    row = list(range(len(hypothesis) + 1))
    for index, left in enumerate(reference, 1):
        current = [index]
        for position, right in enumerate(hypothesis, 1):
            current.append(
                min(
                    current[-1] + 1,
                    row[position] + 1,
                    row[position - 1] + (left != right),
                )
            )
        row = current
    return row[-1] / len(reference)

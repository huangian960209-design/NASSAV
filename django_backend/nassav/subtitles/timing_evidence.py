"""Match native evidence to current cues without inventing or stretching times."""

from abc import ABC, abstractmethod
from collections import Counter

from .alignment import checked_units, number
from .segmentation import dialogue_text


def valid_units(record):
    try:
        return checked_units(
            record.get("units") or [], record["text"], record["start"], record["end"]
        )
    except (KeyError, TypeError, ValueError):
        return []


def evidence_summary(records):
    reasons = Counter()
    states = Counter()
    aligned = 0
    for record in records:
        states[timing_state(record)] += 1
        if valid_units(record):
            aligned += 1
        else:
            reasons[record.get("fallback_reason", "missing_or_invalid_tokens")] += 1
    return {
        "source_segments": len(records),
        "token_segments": aligned,
        "segment_only_segments": len(records) - aligned,
        "fallback_reasons": dict(reasons),
        "states": dict(states),
    }


def timing_state(record):
    """Describe available native evidence; token times remain native estimates."""
    if (
        not number(record.get("start"))
        or not number(record.get("end"))
        or not 0 <= record["start"] < record["end"]
    ):
        return "invalid"
    if valid_units(record):
        return (
            "boundary_corrected"
            if "audio-boundary" in record.get("alignment", "")
            else "token_aligned"
        )
    if record.get("fallback_reason") in (
        "text_changed",
        "ambiguous_evidence",
        "no_matching_evidence",
    ):
        return "estimated"
    return "segment_aligned"


class TimingEvidenceMatcher(ABC):
    @abstractmethod
    def match(self, cues, records):
        """Preserve evidence only when both absolute range and dialogue agree."""


class NativeTimingEvidenceMatcher(TimingEvidenceMatcher):
    def match(self, cues, records):
        # Cues come from a validated SRT. Discard malformed evidence, never the cue.
        candidates = [
            r
            for r in records
            if isinstance(r, dict)
            and number(r.get("start"))
            and number(r.get("end"))
            and r["start"] < r["end"]
            and isinstance(r.get("text"), str)
        ]
        candidates.sort(key=lambda r: (r["start"], r["end"]))
        result, index = [], 0
        for cue in cues:
            start, end = cue["start"], cue["end"]
            while (
                index < len(candidates) and candidates[index]["end"] <= start + 0.0005
            ):
                index += 1
            overlap, cursor = [], index
            while (
                cursor < len(candidates) and candidates[cursor]["start"] < end - 0.0005
            ):
                if candidates[cursor]["end"] > start + 0.0005:
                    overlap.append(candidates[cursor])
                cursor += 1
            ambiguous = any(
                left["end"] > right["start"] + 0.001
                for left, right in zip(overlap, overlap[1:])
            )
            units = (
                []
                if ambiguous
                else [
                    unit
                    for record in overlap
                    for unit in valid_units(record)
                    if unit["start"] >= start - 0.001 and unit["end"] <= end + 0.001
                ]
            )
            # Remove only floating-point noise in native millisecond coordinates.
            units = [
                dict(
                    unit,
                    **{
                        key: round(unit[key], 3)
                        if abs(unit[key] - round(unit[key], 3)) < 1e-6
                        else unit[key]
                        for key in ("start", "end")
                    },
                )
                for unit in units
            ]
            text = "".join(unit["text"] for unit in units).strip()
            # A token crossing a new boundary is excluded, never cut proportionally.
            if units and dialogue_text([dict(text=text)]) == dialogue_text([cue]):
                evidence = dict(overlap[0]) if len(overlap) == 1 else {}
                evidence.pop("segments", None)
                evidence.pop("fallback_reason", None)
                evidence.update(start=start, end=end, text=text, units=units)
                evidence["alignment"] = (
                    "mixed-native-estimated-audio-boundary"
                    if len(overlap) > 1
                    and any("audio-boundary" in r.get("alignment", "") for r in overlap)
                    else overlap[0].get("alignment", "native-estimated")
                )
                evidence["evidence_sources"] = source_ranges(overlap)
                if valid_units(evidence):
                    result.append(evidence)
                    continue
            exact = [
                r
                for r in overlap
                if abs(r["start"] - start) <= 0.001 and abs(r["end"] - end) <= 0.001
            ]
            reason = "no_matching_evidence"
            if ambiguous:
                reason = "ambiguous_evidence"
            elif len(exact) == 1:
                reason = (
                    "text_changed"
                    if dialogue_text(exact) != dialogue_text([cue])
                    else "missing_or_invalid_tokens"
                )
            elif len(exact) > 1:
                reason = "ambiguous_evidence"
            result.append(
                dict(
                    cue,
                    units=[],
                    alignment="segment-only",
                    fallback_reason=reason,
                    evidence_sources=source_ranges(overlap),
                )
            )
        return result


def source_ranges(records):
    """Keep source-window mapping; full immutable evidence stays in native_records."""
    return [
        {
            key: record[key]
            for key in ("start", "end", "window_start", "alignment")
            if key in record
        }
        for record in records
    ]

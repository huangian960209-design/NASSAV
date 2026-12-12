"""Compatibility for bounded, zero-duration whisper.cpp decoding artifacts."""

import math
import unicodedata


def stamp(milliseconds):
    hours, rest = divmod(milliseconds, 3600000)
    minutes, rest = divmod(rest, 60000)
    seconds, fraction = divmod(rest, 1000)
    return f"{hours:02d}:{minutes:02d}:{seconds:02d},{fraction:03d}"


def _speech_tokens_within_audio(segment, maximum):
    """Return True when real speech tokens exist and all finish within ``maximum`` ms."""
    tokens = segment.get("tokens")
    if not isinstance(tokens, list) or not tokens:
        return False
    seen_speech = False
    for token in tokens:
        if not isinstance(token, dict):
            return False
        text = token.get("text")
        if isinstance(text, str) and text.startswith("[_") and text.endswith("]"):
            continue
        offsets = token.get("offsets")
        if not isinstance(offsets, dict):
            return False
        t_start, t_end = offsets.get("from"), offsets.get("to")
        if (
            isinstance(t_start, bool)
            or not isinstance(t_start, int)
            or isinstance(t_end, bool)
            or not isinstance(t_end, int)
            or not 0 <= t_start <= t_end <= maximum
        ):
            return False
        seen_speech = True
    return seen_speech


def bounded_final_end(root, duration):
    """Clamp only a consistent, modest final decoding overrun to real audio end.

    This is an audio boundary correction, not forced alignment. Preserve text,
    starts and raw evidence; the original parser must validate the whole result.
    """
    if not isinstance(root, dict) or not math.isfinite(duration) or duration <= 0:
        return root
    segments = root.get("transcription")
    if (
        not isinstance(segments, list)
        or not segments
        or not isinstance(segments[-1], dict)
    ):
        return root
    final = segments[-1]
    offsets, timestamps = final.get("offsets"), final.get("timestamps")
    if not isinstance(offsets, dict) or not isinstance(timestamps, dict):
        return root
    start, end = offsets.get("from"), offsets.get("to")
    if (
        isinstance(start, bool)
        or not isinstance(start, int)
        or isinstance(end, bool)
        or not isinstance(end, int)
    ):
        return root
    maximum = round(duration * 1000)
    # At most 2s, and at most 15% of the clip (existing upstream allowance is 1s).
    # For short clips where every real speech token finishes within audio end and only
    # the trailing [_TT_*] marker extends up to 2s past audio end, allow the full 2s.
    limit = min(2000, max(1000, int(maximum * 0.15)))
    if (
        maximum + limit < end <= maximum + 2000
        and _speech_tokens_within_audio(final, maximum)
    ):
        limit = 2000
    if not 0 <= start < maximum < end <= maximum + limit:
        return root
    if timestamps.get("from") != stamp(start) or timestamps.get("to") != stamp(end):
        return root
    adjusted = dict(
        final,
        offsets=dict(offsets, to=maximum),
        timestamps=dict(timestamps, to=stamp(maximum)),
        nassav_audio_end_correction={
            "original_end_ms": end,
            "audio_end_ms": maximum,
            "method": "bounded-audio-end",
        },
    )
    return dict(root, transcription=[*segments[:-1], adjusted])


def without_zero_duration(root, duration, *, max_segments, max_text):
    """Remove only well-formed zero-duration artifacts; preserve strict validation."""
    if not isinstance(root, dict) or not math.isfinite(duration) or duration <= 0:
        return root
    segments = root.get("transcription")
    if not isinstance(segments, list) or len(segments) > max_segments:
        return root
    maximum = int(round(duration * 1000))
    kept = []
    previous_end = -1
    for segment in segments:
        if not isinstance(segment, dict):
            return root
        offsets = segment.get("offsets")
        if not isinstance(offsets, dict):
            return root
        start, end = offsets.get("from"), offsets.get("to")
        if (
            isinstance(start, bool)
            or not isinstance(start, int)
            or isinstance(end, bool)
            or not isinstance(end, int)
        ):
            return root
        if start < previous_end:
            return root
        previous_end = end
        if start != end:
            kept.append(segment)
            continue
        text = segment.get("text")
        timestamps = segment.get("timestamps")
        if (
            not 0 <= start <= maximum
            or not isinstance(text, str)
            or len(text) > max_text
        ):
            return root
        if any(
            unicodedata.category(char) == "Cc" and char not in "\r\n\t" for char in text
        ):
            return root
        hours, remainder = divmod(start, 3_600_000)
        minutes, remainder = divmod(remainder, 60_000)
        seconds, milliseconds = divmod(remainder, 1000)
        stamp = f"{hours:02d}:{minutes:02d}:{seconds:02d},{milliseconds:03d}"
        if (
            not isinstance(timestamps, dict)
            or timestamps.get("from") != stamp
            or timestamps.get("to") != stamp
        ):
            return root
    return dict(root, transcription=kept) if len(kept) != len(segments) else root


def install_whisper_timing_compatibility(engine):
    original = engine._parse_whisper_cli_payload
    if getattr(original, "nassav_zero_duration", False):
        return

    def parse(root, island, duration):
        try:
            return original(root, island, duration)
        except engine.SubtitleError:
            cleaned = without_zero_duration(
                root,
                duration,
                max_segments=engine.MAX_WHISPER_SEGMENTS_PER_ISLAND,
                max_text=engine.MAX_WHISPER_TEXT_CHARS,
            )
            cleaned = bounded_final_end(cleaned, duration)
            if cleaned is root:
                raise
            # Re-run every upstream check, including schema, ordering and bounds.
            return original(cleaned, island, duration)

    parse.nassav_zero_duration = True
    engine._parse_whisper_cli_payload = parse

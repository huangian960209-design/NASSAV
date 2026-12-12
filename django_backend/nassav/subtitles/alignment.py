"""Retain native ASR evidence before the pinned engine reduces it to SRT."""

import math
from typing import TypeGuard


def number(value: object) -> TypeGuard[int | float]:
    return (
        not isinstance(value, bool)
        and isinstance(value, (int, float))
        and math.isfinite(value)
    )


def checked_units(units, text, start, end):
    """Native tokens may be unavailable, untimed, or byte fragments: fail closed."""
    if not units or "".join(u["text"] for u in units).strip() != text.strip():
        return []
    previous = start
    for unit in units:
        a, b = unit["start"], unit["end"]
        if not number(a) or not number(b) or a < previous or b < a or b > end + 0.001:
            return []
        previous = a
    # Attach untimed punctuation to its neighbour; never fabricate its duration.
    merged = []
    pending = ""
    for unit in units:
        if unit["end"] <= unit["start"]:
            if merged:
                merged[-1]["text"] += unit["text"]
            else:
                pending += unit["text"]
            continue
        merged.append(dict(unit, text=pending + unit["text"]))
        pending = ""
    return merged


def install_native_timestamps(engine, records):
    whisper = engine._parse_whisper_cli_payload
    reazon = engine._parse_reazonspeech_payload
    batch_args = engine._whisper_cli_batch_args

    def arguments(*args, **kwargs):
        command = batch_args(*args, **kwargs)
        # Pinned whisper.cpp supports full JSON with native token offsets.
        # Do not enable DTW blindly: its model heads and memory costs vary.
        return ["-ojf" if value == "-oj" else value for value in command]

    def parse_whisper(root, island, duration):
        parsed = whisper(root, island, duration)  # all original validation first
        for cue in parsed:
            units = []
            raw = next(
                (
                    item
                    for item in root["transcription"]
                    if abs(island.start + item["offsets"]["from"] / 1000 - cue.start)
                    < 0.002
                ),
                {},
            )
            tokens = raw.get("tokens", [])
            if isinstance(tokens, list):
                for token in tokens:
                    if not isinstance(token, dict) or not isinstance(
                        token.get("text"), str
                    ):
                        units = []
                        break
                    text = token["text"]
                    if text.startswith("[_") or text.startswith("<|"):
                        continue
                    offsets = token.get("offsets", {})
                    if not isinstance(offsets, dict):
                        units = []
                        break
                    a, b = offsets.get("from"), offsets.get("to")
                    if not number(a) or not number(b):
                        units = []
                        break
                    units.append(
                        {
                            "text": text,
                            "start": island.start + a / 1000,
                            "end": island.start + b / 1000,
                            "probability": token.get("p"),
                        }
                    )
            records.append(
                {
                    "start": cue.start,
                    "end": cue.end,
                    "text": cue.text,
                    "units": checked_units(units, cue.text, cue.start, cue.end),
                    "alignment": "whisper-native-estimated-audio-boundary"
                    if raw.get("offsets", {}).get("to", 0) / 1000 + island.start
                    > cue.end + 0.001
                    else "whisper-native-estimated",
                    "raw": raw,
                    "window_start": island.start,
                }
            )
        return parsed

    def parse_reazon(root, window, duration):
        parsed = reazon(root, window, duration)
        if not parsed:
            return parsed
        tokens, starts, durations = (
            root["tokens"],
            root["timestamps"],
            root["durations"],
        )
        units = []
        for index, text in enumerate(tokens):
            local_end = (
                starts[index] + durations[index]
                if durations
                else starts[index + 1]
                if index + 1 < len(starts)
                else parsed[-1].end - window.start
            )
            # End bounds are explicitly estimated when native durations are absent.
            units.append(
                {
                    "text": text,
                    "start": window.start + starts[index],
                    "end": min(window.end, window.start + local_end),
                    "log_probability": root["ys_log_probs"][index],
                }
            )
        records.append(
            {
                "start": parsed[0].start,
                "end": max(parsed[-1].end, units[-1]["end"]),
                "text": root["text"],
                "units": checked_units(
                    units, root["text"], parsed[0].start, window.end
                ),
                "alignment": "reazon-native"
                if durations
                else "reazon-native-estimated-end",
                "raw": root,
                "window_start": window.start,
                "segments": [
                    {"start": c.start, "end": c.end, "text": c.text} for c in parsed
                ],
            }
        )
        return parsed

    engine._whisper_cli_batch_args = arguments
    engine._parse_whisper_cli_payload = parse_whisper
    engine._parse_reazonspeech_payload = parse_reazon

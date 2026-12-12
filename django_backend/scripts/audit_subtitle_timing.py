"""Phase 4B offline audit; never rewrites production subtitles or caches.

Usage: uv run python scripts/audit_subtitle_timing.py --cache ABS_TIMING_JSON
 --audio ABS_FIXED_PCM --output ABS_NEW_DIRECTORY
Preserves evidence and extracts up to six WAV excerpts for human review.
"""

import argparse
import json
from pathlib import Path
import sys
import wave

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from nassav.subtitles.segmentation import (
    SegmentationSettings,
    SubtitleSegmenter,
    SubtitleTimingValidator,
    dialogue_text,
)
from nassav.subtitles.timing_evidence import (
    NativeTimingEvidenceMatcher,
    evidence_summary,
    timing_state,
)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    for name in ("cache", "audio", "output"):
        parser.add_argument("--" + name, type=Path, required=True)
    args = parser.parse_args()
    assert args.cache.stat().st_size <= 64 * 1024 * 1024
    cache = json.loads(args.cache.read_text(encoding="utf-8"))
    native, current = cache["native_records"], cache["records"]
    mapped = NativeTimingEvidenceMatcher().match(current, native)
    assert dialogue_text(mapped) == dialogue_text(current)
    settings = SegmentationSettings.parse(cache["settings"])
    segmented = SubtitleSegmenter(settings).segment(mapped)
    validated = SubtitleTimingValidator(settings).validate(
        segmented, source=mapped, duration=cache.get("duration")
    )
    args.output.mkdir(parents=True, exist_ok=False)
    candidates = [r for r in mapped if timing_state(r) == "estimated"]
    candidates += [r for r in mapped if timing_state(r) == "boundary_corrected"]
    candidates += [r for r in mapped if timing_state(r) == "segment_aligned"]
    excerpts = []
    with wave.open(str(args.audio), "rb") as audio:
        for index, record in enumerate(candidates[:6]):
            start = max(0, record["start"] - 2)
            end = min(audio.getnframes() / audio.getframerate(), record["end"] + 2)
            audio.setpos(int(start * audio.getframerate()))
            target = args.output / f"review-{index:02d}.wav"
            with wave.open(str(target), "wb") as clip:
                clip.setparams(audio.getparams())
                clip.writeframes(
                    audio.readframes(int((end - start) * audio.getframerate()))
                )
            excerpts.append(
                dict(record, clip=target.name, clip_start=start, human_review="pending")
            )
    report = {
        "native": evidence_summary(native),
        "mapped": evidence_summary(mapped),
        "validation": validated,
        "review": excerpts,
        "human_review_complete": False,
    }
    (args.output / "audit.json").write_text(
        json.dumps(report, ensure_ascii=False, indent=2, allow_nan=False),
        encoding="utf-8",
    )
    print(json.dumps(report["mapped"], ensure_ascii=False))


if __name__ == "__main__":
    main()

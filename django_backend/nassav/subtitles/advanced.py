"""Pinned recognition profiles and bounded, cue-preserving local ASR repair."""

import hashlib
import re
import subprocess
import tempfile
from pathlib import Path

LARGE_NAME = "ggml-large-v3-q5_0.bin"
LARGE_SIZE = 1081140203
LARGE_SHA256 = "d75795ecff3f83b5faa89d1900604ad8c780abd5739fae406de19f23ecd98ad1"
REPAIR_VERSION = "suspicious-cues-v1"


def install_large_profile(engine):
    engine.RECOGNITION_PROFILES["extreme"] = engine.RecognitionProfile(
        "extreme", LARGE_NAME, LARGE_SIZE, LARGE_SHA256
    )
    engine.VALID_RECOGNITION_QUALITIES = frozenset(engine.RECOGNITION_PROFILES)


def suspicious_indices(cues):
    """Heuristics, not confidence scores: repetitions or excessive text density."""
    result = []
    for index, cue in enumerate(cues):
        times = re.findall(r"(\d+):(\d+):(\d+)[,.](\d+)", cue.timing)
        if len(times) != 2:
            continue
        seconds = [
            int(h) * 3600 + int(m) * 60 + int(s) + int(ms) / 1000
            for h, m, s, ms in times
        ]
        text = re.sub(r"\s", "", cue.text)
        repeated = bool(re.search(r"(.{2,12})\1{3,}", text))
        duplicate = (
            index >= 2 and cue.text == cues[index - 1].text == cues[index - 2].text
        )
        dense = len(text) > 18 * max(1, seconds[1] - seconds[0])
        if repeated or duplicate or dense:
            result.append((index, seconds[0], seconds[1]))
    return result


def repair_japanese(engine, video, progress, cancelled):
    """Only repair app-owned Japanese, at most 12 short windows per invocation."""
    path = Path(engine.subtitle_paths(video)["ja"])
    manifest_path = engine._subtitle_provenance_path(video)
    manifest = engine._load_subtitle_provenance(manifest_path)
    entry = manifest.get("tracks", {}).get("ja", {})
    if not isinstance(entry, dict):
        return {"repaired": 0, "skipped_manual": True}
    if not path.is_file():
        return {"repaired": 0, "skipped_manual": False}
    digest = hashlib.sha256(path.read_bytes()).hexdigest()
    if (
        entry.get("generator") not in ("uav", "jable")
        or entry.get("srt_sha256") != digest
    ):
        return {"repaired": 0, "skipped_manual": True}
    marker = {"version": REPAIR_VERSION, "sha256": digest, "model": LARGE_SHA256}
    if manifest.get("nassav_repair") == marker:
        return {"repaired": 0, "skipped_manual": False}
    cues = engine.parse_srt(path.read_text(encoding="utf-8-sig"))
    candidates = [
        (i, start, end)
        for i, start, end in suspicious_indices(cues)
        if 0 < end - start <= 30
    ][:12]
    changed = 0
    for number, (index, start, end) in enumerate(candidates):
        if cancelled():
            raise engine.SubtitleCancelled()
        progress("rerecognize", int(number * 100 / len(candidates)))
        with tempfile.TemporaryDirectory(
            prefix="nassav-repair-", dir=path.parent
        ) as folder:
            clip = Path(folder) / "clip.wav"
            command = [
                engine.locate_ffmpeg(),
                "-v",
                "error",
                "-ss",
                str(start),
                "-i",
                video,
                "-t",
                str(end - start),
                "-vn",
                "-ar",
                "16000",
                "-ac",
                "1",
                str(clip),
            ]
            if not command[0]:
                raise RuntimeError("局部重辨識需要 FFmpeg")
            process = subprocess.Popen(
                command,
                stdout=subprocess.DEVNULL,
                stderr=subprocess.DEVNULL,
                creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
            )
            try:
                import time

                began = time.monotonic()
                while process.poll() is None:
                    if cancelled():
                        raise engine.SubtitleCancelled()
                    if time.monotonic() - began > 120:
                        raise RuntimeError("局部音訊擷取逾時")
                    time.sleep(0.1)
                if process.returncode:
                    raise RuntimeError("局部音訊擷取失敗")
            finally:
                if process.poll() is None:
                    process.kill()
                    process.wait()
            with engine._recognition_profile_scope(
                engine.RECOGNITION_PROFILES["extreme"]
            ):
                engine.generate_subtitles(str(clip), "ja", cancel_check=cancelled)
            generated = clip.with_suffix(".ja.srt")
            if generated.is_file():
                text = " ".join(
                    c.text
                    for c in engine.parse_srt(generated.read_text(encoding="utf-8-sig"))
                ).strip()
                if text and text != cues[index].text:
                    cues[index] = engine.SrtCue(
                        cues[index].index, cues[index].timing, text
                    )
                    changed += 1
    if changed:
        engine._atomic_write_text(str(path), engine.render_srt(cues))
        entry["srt_sha256"] = hashlib.sha256(path.read_bytes()).hexdigest()
        for language in ("en", "zh-TW"):
            if language in manifest["tracks"]:
                manifest["tracks"][language]["translation_signature"] = ""
    marker["sha256"] = entry["srt_sha256"]
    manifest["nassav_repair"] = marker
    engine._save_subtitle_provenance(manifest_path, manifest)
    progress("rerecognize", 100)
    return {"repaired": changed, "examined": len(candidates), "skipped_manual": False}

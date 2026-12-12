"""Read only bounded, library-owned sidecars; never accept a client file path."""

import html
import hashlib
import re
from pathlib import Path

from django.conf import settings

from nassav.download_stream import library_video_path
from nassav.models import AVResource, XVideo
from nassav.xvideo.paths import resolve_under
from nassav.xvideo.serialize import video_file

LANGUAGES = {"ja": "日本語", "en": "English", "zh-TW": "繁體中文", "und": "原有字幕"}
MAX_BYTES = 32 * 1024 * 1024
TIMING = re.compile(
    r"^(\d{2,}):([0-5]\d):([0-5]\d)[,.](\d{3})\s+-->\s+"
    r"(\d{2,}):([0-5]\d):([0-5]\d)[,.](\d{3})$"
)


def media_path(target: str) -> tuple[str, Path]:
    if re.fullmatch(r"x:[1-9]\d{0,17}", target):
        video = XVideo.objects.filter(pk=int(target[2:]), file_exists=True).first()
        if not video:
            raise FileNotFoundError("影片不存在")
        path = video_file(video)
        canonical = f"x:{video.pk}"
    elif re.fullmatch(r"[A-Za-z0-9_-]{1,190}", target):
        canonical = target.upper()
        if not AVResource.objects.filter(avid=canonical).exists():
            raise FileNotFoundError("影片不存在")
        path = library_video_path(canonical)
        if path:
            path = resolve_under(Path(settings.VIDEO_DIR), path.name)
    else:
        raise ValueError("影片識別碼無效")
    if not path or not path.is_file():
        raise FileNotFoundError("請先下載影片")
    return canonical, path


def sidecar(video: Path, language: str, *, legacy=False) -> Path:
    if not isinstance(language, str) or language not in LANGUAGES:
        raise ValueError("字幕語言無效")
    suffix = ".srt" if language == "und" else f".{language}.srt"
    directory = video.parent
    root = getattr(settings, "SUBTITLE_DIR", None)
    if root and not legacy:
        import hashlib

        # Separate libraries and identically named videos without accepting client paths.
        identity = str(video.resolve())
        for group, setting in (("av", "VIDEO_DIR"), ("x", "XVIDEO_DIR")):
            try:
                identity = (
                    group
                    + "/"
                    + str(
                        video.resolve().relative_to(
                            Path(getattr(settings, setting)).resolve()
                        )
                    )
                )
                break
            except (ValueError, AttributeError):
                continue
        directory = Path(root) / hashlib.sha256(identity.encode()).hexdigest()[:24]
    candidate = directory / video.with_suffix(suffix).name
    if candidate.is_symlink() or candidate.resolve().parent != directory.resolve():
        raise ValueError("字幕路徑無效")
    return candidate


def existing_sidecar(video: Path, language: str) -> Path:
    current = sidecar(video, language)
    return current if current.is_file() else sidecar(video, language, legacy=True)


def parse_srt(text: str) -> list[tuple[str, str]]:
    if not isinstance(text, str) or len(text.encode("utf-8")) > MAX_BYTES:
        raise ValueError("字幕檔過大")
    text = text.lstrip("\ufeff").replace("\r\n", "\n").replace("\r", "\n").strip()
    cues = []
    previous = -1
    for block in re.split(r"\n[ \t]*\n", text):
        lines = block.splitlines()
        if lines and lines[0].strip().isdigit():
            lines.pop(0)
        match = TIMING.fullmatch(lines[0].strip()) if lines else None
        if not match or len(lines) < 2:
            raise ValueError("SRT 格式或時間軸無效")
        values = [int(value) for value in match.groups()]
        start = ((values[0] * 60 + values[1]) * 60 + values[2]) * 1000 + values[3]
        end = ((values[4] * 60 + values[5]) * 60 + values[6]) * 1000 + values[7]
        content = "\n".join(lines[1:]).strip()
        if start < previous or end <= start or not content or "\x00" in content:
            raise ValueError("SRT 格式或時間軸無效")
        if len(content) > 16384 or len(cues) >= 100000:
            raise ValueError("字幕內容超過限制")
        previous = start
        timing = lines[0].strip().replace(",", ".")
        # Treat imported markup as text, including WebVTT control sequences.
        cues.append((timing, html.escape(content, quote=False)))
    if not cues:
        raise ValueError("字幕不可為空")
    return cues


def read_srt(path: Path) -> str:
    with path.open("rb") as handle:
        data = handle.read(MAX_BYTES + 1)
    if len(data) > MAX_BYTES:
        raise ValueError("字幕檔過大")
    try:
        return data.decode("utf-8-sig")
    except UnicodeDecodeError as exc:
        raise ValueError("請使用 UTF-8 編碼的 SRT") from exc


def to_vtt(text: str) -> str:
    return (
        "WEBVTT\n\n"
        + "\n\n".join(
            f"{time} position:50%,center align:center size:78% line:90%,end\n{cue}"
            for time, cue in parse_srt(text)
        )
        + "\n"
    )


def tracks(video: Path) -> list[dict]:
    result = []
    for language, label in LANGUAGES.items():
        try:
            path = existing_sidecar(video, language)
            if not path.is_file():
                continue
            parse_srt(read_srt(path))
            result.append(
                {
                    "language": language,
                    "label": label,
                    "version": hashlib.sha256(path.read_bytes()).hexdigest(),
                }
            )
        except (OSError, ValueError):
            continue
    return result

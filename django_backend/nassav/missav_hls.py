"""Fetch MissAV HLS media with the same browser profile used for its pages."""

from __future__ import annotations

import re
import subprocess
from contextlib import nullcontext
from collections.abc import Callable
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from tempfile import TemporaryDirectory
from threading import Lock
from typing import cast
from urllib.parse import urljoin, urlparse

from curl_cffi import requests
from curl_cffi.requests import BrowserTypeLiteral, ProxySpec
from loguru import logger

_URI = re.compile(r'URI="([^"]+)"')
_IMAGE_HEADERS = (b"\xff\xd8\xff", b"\x89PNG", b"GIF8")


def _fetch(
    url: str,
    headers: dict[str, str],
    impersonate: str,
    proxies: dict[str, str] | None,
    timeout: int,
    session: requests.Session | None = None,
) -> bytes:
    with (
        nullcontext(session)
        if session is not None
        else requests.Session(trust_env=False)
    ) as client:
        for attempt in range(3):
            try:
                response = client.get(
                    url,
                    headers=headers,
                    impersonate=cast(BrowserTypeLiteral, impersonate),
                    proxies=cast(ProxySpec | None, proxies),
                    timeout=timeout,
                )
                response.raise_for_status()
                return response.content
            except requests.exceptions.RequestException:
                if attempt == 2:
                    raise
    raise RuntimeError("unreachable")


def _fix_ts(data: bytes) -> bytes:
    """Remove an image prefix when the segment contains hidden MPEG-TS packets."""
    if not data.startswith(_IMAGE_HEADERS):
        return data
    for offset in range(len(data) - 188):
        if data[offset] != 0x47 or data[offset + 188] != 0x47:
            continue
        if len(data) > offset + 376 and data[offset + 376] != 0x47:
            continue
        pid = ((data[offset + 1] & 0x1F) << 8) | data[offset + 2]
        if pid in (0, 17):
            return data[offset:]
    raise ValueError("Cannot locate MPEG-TS data after image prefix")


def download_media(
    playlist_url: str,
    video_path: Path | str,
    headers: dict[str, str],
    impersonate: str,
    proxies: dict[str, str] | None = None,
    timeout: int = 30,
    progress_callback: Callable[[float, str, str], None] | None = None,
) -> None:
    """Download an HLS media playlist and remux it to MP4."""
    video_path = Path(video_path)
    if video_path.exists():
        raise FileExistsError(f"Video already exists: {video_path}")

    playlist = _fetch(playlist_url, headers, impersonate, proxies, timeout).decode(
        "utf-8-sig"
    )
    if "#EXTM3U" not in playlist or "#EXT-X-STREAM-INF" in playlist:
        raise ValueError("Expected a media playlist")
    if "#EXT-X-BYTERANGE" in playlist:
        raise ValueError("HLS byte ranges are not supported")

    video_path.parent.mkdir(parents=True, exist_ok=True)
    with TemporaryDirectory(prefix=".missav-hls-", dir=video_path.parent) as temp_dir:
        temp = Path(temp_dir)
        segments: list[tuple[str, Path]] = []
        local_lines: list[str] = []
        resources: dict[str, str] = {}
        for line in playlist.splitlines():
            stripped = line.strip()
            if stripped.startswith(("#EXT-X-KEY:", "#EXT-X-MAP:")):
                match = _URI.search(line)
                if match:
                    resource_url = urljoin(playlist_url, match.group(1))
                    if resource_url not in resources:
                        name = f"resource-{len(resources):04d}.bin"
                        (temp / name).write_bytes(
                            _fetch(
                                resource_url,
                                headers,
                                impersonate,
                                proxies,
                                timeout,
                            )
                        )
                        resources[resource_url] = name
                    line = (
                        line[: match.start(1)]
                        + resources[resource_url]
                        + line[match.end(1) :]
                    )
            elif stripped and not stripped.startswith("#"):
                segment_url = urljoin(playlist_url, stripped)
                suffix = Path(urlparse(segment_url).path).suffix.lower()
                if suffix not in (".ts", ".m4s", ".mp4"):
                    suffix = ".ts"
                name = f"segment-{len(segments):06d}{suffix}"
                segments.append((segment_url, temp / name))
                line = name
            local_lines.append(line)
        if not segments:
            raise ValueError("Media playlist contains no segments")

        (temp / "local.m3u8").write_text(
            "\n".join(local_lines) + "\n", encoding="utf-8"
        )

        progress = 0
        progress_lock = Lock()
        total = len(segments)

        def fetch_group(items: list[tuple[str, Path]]) -> None:
            nonlocal progress
            with requests.Session(trust_env=False) as session:
                for url, path in items:
                    data = _fetch(url, headers, impersonate, proxies, timeout, session)
                    if path.suffix == ".ts":
                        data = _fix_ts(data)
                    path.write_bytes(data)
                    with progress_lock:
                        progress += 1
                        if progress % 80 == 0 or progress == total:
                            logger.info(f"MissAV segments: {progress}/{total}")
                        if progress_callback:
                            percent = round(progress / total * 100, 1)
                            progress_callback(percent, "", "")

        logger.info(f"Downloading {total} MissAV segments")
        with ThreadPoolExecutor(max_workers=4) as executor:
            list(executor.map(fetch_group, (segments[index::4] for index in range(4))))

        temporary_video = temp / "video.mp4"
        result = subprocess.run(
            [
                "ffmpeg",
                "-hide_banner",
                "-loglevel",
                "error",
                "-nostdin",
                "-protocol_whitelist",
                "file,crypto,data",
                "-allowed_extensions",
                "ALL",
                "-i",
                str(temp / "local.m3u8"),
                "-c",
                "copy",
                "-movflags",
                "+faststart",
                str(temporary_video),
            ],
            capture_output=True,
            text=True,
            encoding="utf-8",
            errors="replace",
            check=False,
        )
        if result.returncode != 0 or not temporary_video.is_file():
            raise RuntimeError(f"FFmpeg remux failed: {result.stderr.strip()}")
        if video_path.exists():
            raise FileExistsError(f"Video already exists: {video_path}")
        temporary_video.replace(video_path)

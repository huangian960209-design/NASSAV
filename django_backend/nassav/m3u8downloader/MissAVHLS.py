"""MissAV transport adapter for the shared download interface."""

from pathlib import Path
from urllib.parse import urlsplit

from django.conf import settings

from nassav.constants import IMPERSONATE
from nassav.missav_hls import download_media
from .M3u8DownloaderBase import M3u8DownloaderBase


class MissAVHLS(M3u8DownloaderBase):
    def get_downloader_name(self) -> str:
        return "MissAV HLS (curl_cffi + ffmpeg)"

    def download(
        self,
        url,
        output_dir,
        output_name,
        referer,
        user_agent,
        thread_count=32,
        retry_count=5,
        progress_callback=None,
    ) -> bool:
        from nassav.cloudflare_config import browser_headers, missav_impersonate

        profile = settings.CLOUDFLARE_CONFIG
        overrides = browser_headers(profile, Path(settings.CONFIG_PATH).parent)
        parsed = urlsplit(referer)
        headers = {
            "Referer": referer,
            "Origin": f"{parsed.scheme}://{parsed.netloc}",
            "User-Agent": overrides.get("User-Agent", user_agent),
        }
        # Page clearance cookies belong to the site, not arbitrary CDN hosts.
        if urlsplit(url).hostname == parsed.hostname and overrides.get("Cookie"):
            headers["Cookie"] = overrides["Cookie"]
        download_media(
            url,
            Path(output_dir) / f"{output_name}.mp4",
            headers,
            missav_impersonate(profile, IMPERSONATE),
            proxies={"http": self.proxy, "https": self.proxy} if self.proxy else None,
            progress_callback=progress_callback,
        )
        return True

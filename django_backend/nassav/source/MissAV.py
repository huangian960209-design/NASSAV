import ast
import re
from typing import Optional, Tuple
from urllib.parse import urljoin, urlsplit, quote, urlencode
from xml.etree import ElementTree

from bs4 import BeautifulSoup

from curl_cffi import requests
from django.conf import settings
from django.core.cache import cache
from loguru import logger
from nassav.constants import HEADERS, IMPERSONATE
from nassav.page_fetching import (
    PageFetchService,
    create_page_fetch_service,
    validate_strategy,
)
from nassav.source.CookieRepository import source_cookie_repository
from nassav.scraper.AVDownloadInfo import AVDownloadInfo
from nassav.source.SourceBase import SourceBase
from nassav.source.missav_metadata import parse_missav_metadata


class MissAV(SourceBase):
    """MissAV下载器"""

    def __init__(
        self,
        proxy: Optional[str] = None,
        timeout: int = 15,
        *,
        page_fetcher: PageFetchService | None = None,
        cookie_saver=None,
    ):
        super().__init__(proxy, timeout)
        source_config = settings.SOURCE_CONFIG.get("missav", {})
        self.domain = source_config.get("domain", "missav.ai")
        self.browser_fetch_strategy = validate_strategy(
            source_config.get("browser_fetch_strategy", "browser_first")
        )
        self.page_fetcher = page_fetcher or create_page_fetch_service(
            settings.BROWSER_FETCH_CONFIG, proxy_url=proxy
        )
        self._cookie_saver = cookie_saver

    def get_source_name(self) -> str:
        return "MissAV"

    def _parse_listing_results(self, html: str) -> list[dict]:
        items = {}
        soup = BeautifulSoup(html, "html.parser")
        for card in soup.select(".thumbnail"):
            anchor = card.select_one("a.text-secondary[href]")
            if anchor is None:
                continue
            title = anchor.get_text(" ", strip=True)
            match = re.match(r"([A-Z]+(?:-[A-Z]+)*-\d+)", title, re.I)
            if match is None:
                continue
            avid = match.group(1).upper()
            image = card.find("img")
            duration = next(
                (
                    text
                    for text in card.stripped_strings
                    if re.fullmatch(r"\d+:\d{2}(?::\d{2})?", text)
                ),
                "",
            )
            items[avid] = {
                "avid": avid,
                "title": title,
                "source": self.get_source_name(),
                "detail_url": urljoin(
                    f"https://{self.domain}/", str(anchor.get("href", ""))
                ),
                "cover_url": str(image.get("data-src") or image.get("src") or "")
                if image
                else "",
                "metrics": {"duration": duration},
            }
        return list(items.values())

    def _listing(self, path: str, page: int, force_refresh: bool) -> list[dict]:
        url = f"https://{self.domain}{path}?{urlencode({'page': max(1, int(page))})}"
        key = f"missav-listing:{url}"
        if not force_refresh:
            cached = cache.get(key)
            if isinstance(cached, list):
                return cached
        result = self.page_fetcher.for_lookup().fetch(
            url,
            direct_fetch=lambda: self.fetch_page(
                url, referer=f"https://{self.domain}/"
            ),
            validator=lambda html: bool(
                BeautifulSoup(html, "html.parser").select_one(".thumbnail")
            ),
            strategy=self.browser_fetch_strategy,
            source=self.get_source_name(),
        )
        if not result.ok:
            return []
        items = self._parse_listing_results(result.html)
        cache.set(key, items, timeout=300)
        return items

    def search(self, keyword: str, page=1, *, force_refresh=False):
        keyword = str(keyword).strip()
        return (
            self._listing("/cn/search/" + quote(keyword, safe=""), page, force_refresh)
            if keyword
            else []
        )

    def _mapped_listing(self, kind, slug, page, force_refresh, listing_url):
        path = f"/cn/{kind}/{quote(str(slug), safe='')}"
        parsed = urlsplit(listing_url)
        if (
            parsed.scheme == "https"
            and parsed.hostname == urlsplit(f"https://{self.domain}").hostname
            and f"/{kind}/" in parsed.path
        ):
            path = parsed.path
        return self._listing(path, page, force_refresh)

    def get_actress_videos(
        self, actress_slug, page=1, force_refresh=False, listing_url=""
    ):
        return self._mapped_listing(
            "actresses", actress_slug, page, force_refresh, listing_url
        )

    def get_tag_videos(self, tag_slug, page=1, force_refresh=False, listing_url=""):
        return self._mapped_listing("tags", tag_slug, page, force_refresh, listing_url)

    def get_supplemental_metadata(self, html: str) -> dict:
        return parse_missav_metadata(html)

    def get_html(self, avid: str) -> Optional[str]:
        """Fetch candidates in their original order and validate both paths alike."""
        import time
        from uuid import uuid4

        request_id = uuid4().hex[:12]
        avid_lower = avid.lower()
        urls = [
            f"https://{self.domain}/cn/{avid_lower}-chinese-subtitle",
            f"https://{self.domain}/{avid_lower}-chinese-subtitle",
            f"https://{self.domain}/cn/{avid_lower}",
            f"https://{self.domain}/{avid_lower}",
        ]
        fetcher = self.page_fetcher.for_lookup()
        for candidate_index, url in enumerate(urls, start=1):
            result = fetcher.fetch(
                url,
                direct_fetch=lambda url=url: self.fetch_page(
                    url, referer=f"https://{self.domain}/search/{avid_lower}"
                ),
                validator=lambda html: self._is_detail_page_html(html, avid),
                strategy=self.browser_fetch_strategy,
                source=self.get_source_name(),
                candidate_index=candidate_index,
                request_id=request_id,
            )
            if result.ok:
                self.last_error_code = None
                return result.html
            time.sleep(1)
        return None

    def _is_detail_page_html(self, html: str, avid: str) -> bool:
        if not self._extract_playlist_url(html):
            return False
        title = self._detail_title(html)
        return bool(
            re.search(rf"(?<![a-z0-9]){re.escape(avid)}(?![a-z0-9])", title, re.I)
        )

    @staticmethod
    def _detail_title(html: str) -> str:
        tag = BeautifulSoup(html, "html.parser").find("meta", property="og:title")
        return str(tag.get("content") or "") if tag else ""

    def set_cookie_auto(self, force_refresh: bool = False) -> bool:
        """Save browser cookies only after validating the home page."""
        if not self.page_fetcher.browser:
            return super().set_cookie_auto(force_refresh)
        source_name = self.get_source_name()
        if not force_refresh:
            existing = source_cookie_repository.get_cookie(source_name)
            if existing:
                self.cookie = existing
                return True
        from urllib.parse import urlparse

        home_url = f"https://{self.domain}/"
        result = self.page_fetcher.browser.fetch(
            home_url, timeout_ms=self.page_fetcher.timeout_ms
        )
        if not result.ok or not self.page_fetcher.same_site(home_url, result.final_url):
            return False
        if (
            self.page_fetcher.is_challenge(result.html)
            or "missav" not in result.html.lower()
        ):
            return False
        cookies = []
        target_host = urlparse(home_url).hostname or ""
        for item in result.cookies:
            name, value = item.get("name"), item.get("value")
            domain = str(item.get("domain") or target_host).lstrip(".").lower()
            if (
                name
                and value
                and (target_host == domain or target_host.endswith("." + domain))
            ):
                cookies.append(f"{name}={value}")
        if not cookies:
            return False
        cookie_str = "; ".join(cookies)
        if self._cookie_saver:
            return bool(self._cookie_saver(cookie_str))
        source_cookie_repository.set_cookie(source_name, cookie_str)
        self.cookie = cookie_str
        return True

    def parse_html(self, html: str) -> Optional[AVDownloadInfo]:
        """解析 HTML 获取核心下载信息（m3u8、avid、title）

        其他元数据（发行日期、时长、演员等）由 JavBus Scraper 提供
        """
        info = AVDownloadInfo()
        info.source = self.get_source_name()

        # 1. 提取 m3u8（必需）
        playlist_url = self._extract_playlist_url(html)
        if playlist_url:
            result = self._get_highest_quality_m3u8(playlist_url)
            if result:
                m3u8_url, resolution = result
                info.m3u8 = m3u8_url
            else:
                logger.error("未找到有效视频流")
                return None
        else:
            logger.error("未找到有效 uuid")
            return None

        # 2. 提取标题和 AVID
        if not self._extract_metadata(html, info):
            return None

        return info

    def _extract_playlist_url(self, html: str) -> Optional[str]:
        """Read the player's source without executing the site's JavaScript."""
        source_pattern = (
            r"\bsource\s*=\s*['\"](https?://[^'\"\s]+\.m3u8(?:\?[^'\"\s]*)?)['\"]"
        )
        match = re.search(source_pattern, html.replace(r"\/", "/"))
        if match:
            return match.group(1)
        # Decode only the string payload and dictionary of Dean Edwards packer.
        # Empty dictionary entries deliberately leave the encoded word intact
        # (e.g. the literal CDN subdomain 'c' in the current MissAV player).
        packed_pattern = (
            r"\}\(\s*('(?:\\.|[^'\\])*')\s*,\s*(\d+)\s*,\s*\d+\s*,\s*"
            r"('(?:\\.|[^'\\])*')\.split\('\|'\)"
        )
        for packed in re.finditer(packed_pattern, html):
            base = int(packed.group(2))
            if not 2 <= base <= 36:
                continue
            try:
                payload = ast.literal_eval(packed.group(1))
                words = ast.literal_eval(packed.group(3)).split("|")

                def decode(token):
                    try:
                        index = int(token.group(), base)
                    except ValueError:
                        return token.group()
                    return (
                        words[index]
                        if index < len(words) and words[index]
                        else token.group()
                    )

                decoded = re.sub(r"\b\w+\b", decode, payload)
            except (ValueError, SyntaxError):
                continue
            match = re.search(source_pattern, decoded.replace(r"\/", "/"))
            if match:
                return match.group(1)
        uuid = self._extract_uuid(html)
        return f"https://surrit.com/{uuid}/playlist.m3u8" if uuid else None

    def _extract_uuid(self, html: str) -> Optional[str]:
        try:
            match = re.search(r"m3u8\|([a-f0-9|]+)\|com\|surrit\|https\|video", html)
            if match:
                return "-".join(match.group(1).split("|")[::-1])
            return None
        except Exception as e:
            logger.error(f"UUID提取异常: {str(e)}")
            return None

    def _extract_metadata(self, html: str, metadata: AVDownloadInfo) -> bool:
        """提取核心元数据：AVID 和 source_title（备用标题）"""
        try:
            title_content = self._detail_title(html)
            if title_content:
                # 尝试从标题中分离 AVID
                code_match = re.search(r"^([A-Z]+(?:-[A-Z]+)*-\d+)", title_content)
                if code_match:
                    metadata.avid = code_match.group(1)
                    metadata.source_title = title_content.replace(
                        metadata.avid, ""
                    ).strip()
                else:
                    metadata.source_title = title_content.strip()
            return True
        except Exception as e:
            logger.error(f"核心元数据解析异常: {str(e)}")
            return False

    def _get_highest_quality_m3u8(self, playlist_url: str) -> Optional[Tuple[str, str]]:
        try:
            headers = {
                "User-Agent": HEADERS["User-Agent"],
                "Referer": f"https://{self.domain}/",
                "Origin": f"https://{self.domain}",
            }
            response = requests.get(
                playlist_url,
                headers=headers,
                proxies=self.proxies,
                timeout=10,
                impersonate=IMPERSONATE,
            )
            if response.status_code == 403:
                try:
                    disabled = (
                        ElementTree.fromstring(response.content).findtext("Code")
                        == "UserDisable"
                    )
                except ElementTree.ParseError:
                    disabled = False
                if disabled:
                    self.last_error_code = 410
                    logger.warning("MissAV media is disabled by the CDN (UserDisable)")
                    return None
            response.raise_for_status()
            playlist_content = response.text

            if (
                playlist_content.lstrip().startswith("#EXTM3U")
                and "#EXTINF:" in playlist_content
            ):
                return str(response.url), ""

            streams = []
            pattern = re.compile(
                r"#EXT-X-STREAM-INF:BANDWIDTH=(\d+),.*?RESOLUTION=(\d+x\d+).*?\n(.*)"
            )

            for match in pattern.finditer(playlist_content):
                bandwidth = int(match.group(1))
                resolution = match.group(2)
                url = match.group(3).strip()
                streams.append((bandwidth, resolution, url))

            streams.sort(reverse=True, key=lambda x: x[0])

            if streams:
                best_stream = streams[0]
                full_url = urljoin(str(response.url), best_stream[2])
                return full_url, best_stream[1]
            return None

        except Exception as e:
            status_code = getattr(getattr(e, "response", None), "status_code", None)
            if isinstance(status_code, int):
                self.last_error_code = status_code
            logger.error(f"获取最高质量流失败: {str(e)}")
            return None

    def get_cover_url(self, html: str) -> Optional[str]:
        """从HTML中提取封面URL"""
        try:
            # MissAV的封面通常在og:image标签中
            match = re.search(r'<meta property="og:image" content="([^"]+)"', html)
            if match:
                return match.group(1)
            return None
        except Exception as e:
            logger.error(f"封面URL提取失败: {e}")
            return None

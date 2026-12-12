"""讀寫 NASSAV : X 下載器的推文 HTML。"""

from __future__ import annotations

import re
from html.parser import HTMLParser
from pathlib import Path
from urllib.parse import quote, unquote

_FILENAME = re.compile(r"^(?P<account>.+)-(?P<tweet>\d{15,})-(?P<serial>\d{2})$")
_EMPTY_ARTICLE = "（此推文沒有文字內容）"
_SCREEN_NAME = re.compile(r"發文者：@(\S+)")
_POST_LINK = re.compile(
    r"https?://(?:t\.co/[A-Za-z0-9]+|"
    r"(?:www\.)?(?:x|twitter)\.com/(?:[A-Za-z0-9_]+/status|i/web/status)/\d+)"
    r"(?:\?[^\s<>]*)?",
    re.IGNORECASE,
)


def clean_tweet_content(content: str) -> str:
    """Keep post text separate from X post/media links and the footer link."""
    return "\n".join(
        line.rstrip(" \t") for line in _POST_LINK.sub("", content).splitlines()
    ).strip()


def escape_html(value: str) -> str:
    return (
        value.replace("&", "&amp;")
        .replace("<", "&lt;")
        .replace(">", "&gt;")
        .replace('"', "&quot;")
        .replace("'", "&#39;")
    )


def filename_identity(relative: str) -> tuple[str, str]:
    stem = Path(relative).stem
    matched = _FILENAME.fullmatch(stem)
    if not matched:
        return "", ""
    return matched.group("account"), matched.group("tweet")


class TweetSidecar:
    def __init__(
        self,
        *,
        video_relative: str,
        display_name: str = "",
        screen_name: str = "",
        content: str = "",
        thumbnail_name: str = "",
        user_id: str = "",
        published: str = "",
        tweet_id: str = "",
    ):
        self.video_relative = video_relative.replace("\\", "/").strip()
        self.display_name = display_name.strip()
        self.screen_name = screen_name.strip().lstrip("@")
        self.content = clean_tweet_content(content)
        self.thumbnail_name = thumbnail_name.replace("\\", "/").split("/")[-1]
        self.user_id = user_id.strip()
        self.published = published.strip()
        self.tweet_id = tweet_id.strip()

    @property
    def creator_name(self) -> str:
        return (self.display_name or self.screen_name)[:200]

    def html_relative(self) -> str:
        return Path(self.video_relative).with_suffix(".html").as_posix()


class _Parser(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self._capture = ""
        self._buffer: list[str] = []
        self.h1 = ""
        self.article = ""
        self.paragraphs: list[str] = []
        self._dt = ""
        self.fields: dict[str, str] = {}
        self.image = ""

    def handle_starttag(self, tag, attrs):
        if tag in {"h1", "article", "dt", "dd", "p"}:
            self._capture = tag
            self._buffer = []
        elif tag == "img" and not self.image:
            self.image = dict(attrs).get("src", "")

    def handle_endtag(self, tag):
        if tag != self._capture:
            return
        text = "".join(self._buffer).strip()
        if tag == "h1":
            self.h1 = text
        elif tag == "article":
            self.article = text
        elif tag == "p":
            self.paragraphs.append(text)
        elif tag == "dt":
            self._dt = text
        elif tag == "dd" and self._dt:
            self.fields[self._dt] = text
            self._dt = ""
        self._capture = ""
        self._buffer = []

    def handle_data(self, data):
        if self._capture:
            self._buffer.append(data)


def parse_tweet_html(text: str) -> TweetSidecar | None:
    parser = _Parser()
    parser.feed(text)
    video = parser.fields.get("對應影片", "").replace("\\", "/").strip()
    if not video or ".." in Path(video).parts:
        return None
    screen = ""
    for paragraph in parser.paragraphs:
        matched = _SCREEN_NAME.search(paragraph)
        if matched:
            screen = matched.group(1)
            break
    content = parser.article
    if content == _EMPTY_ARTICLE:
        content = ""
    thumbnail = unquote(parser.image or "").replace("\\", "/").split("/")[-1]
    return TweetSidecar(
        video_relative=video,
        display_name=parser.h1,
        screen_name=screen,
        content=content,
        thumbnail_name=thumbnail,
        user_id=parser.fields.get("使用者 ID", ""),
        published=parser.fields.get("發布時間（UTC）", ""),
        tweet_id=parser.fields.get("推文 ID", ""),
    )


def render_tweet_html(sidecar: TweetSidecar) -> str:
    account, tweet_from_name = filename_identity(sidecar.video_relative)
    screen = sidecar.screen_name or account
    display = sidecar.display_name or screen
    tweet_id = sidecar.tweet_id or tweet_from_name or "未知"
    published = sidecar.published or "未知"
    user_id = sidecar.user_id or "未知"
    content = sidecar.content or _EMPTY_ARTICLE
    image = ""
    if sidecar.thumbnail_name:
        src = quote(sidecar.thumbnail_name, safe="")
        image = (
            f'<figure><img src="{src}" alt="影片縮圖">'
            "<figcaption>本機影片縮圖</figcaption></figure>"
        )
    url = (
        f"https://x.com/{quote(screen, safe='')}/status/{quote(tweet_id, safe='')}"
        if screen and tweet_id != "未知"
        else "https://x.com"
    )
    title = f"{display} — {tweet_id}" if display else tweet_id
    return (
        "<!doctype html>\n"
        '<html lang="zh-TW"><head><meta charset="utf-8">'
        '<meta name="viewport" content="width=device-width, initial-scale=1">'
        '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; '
        "img-src 'self' file: data:; style-src 'unsafe-inline'; base-uri 'none'; "
        "form-action 'none'\">"
        f"<title>{escape_html(title)}</title>\n"
        "<style>body{font-family:system-ui,sans-serif;max-width:56rem;margin:3rem auto;"
        "padding:0 1.5rem;line-height:1.7;color-scheme:light dark}"
        "article{white-space:pre-wrap;overflow-wrap:anywhere}img{max-width:100%;height:auto}"
        "figure{margin:2rem 0}dl{overflow-wrap:anywhere}dt{font-weight:bold}"
        "dd{margin:0 0 1rem}</style></head>\n"
        f"<body><h1>{escape_html(display)}</h1>"
        f"<p>發文者：@{escape_html(screen)}</p><dl>"
        f"<dt>使用者 ID</dt><dd>{escape_html(user_id)}</dd>"
        f"<dt>發布時間（UTC）</dt><dd>{escape_html(published)}</dd>"
        f"<dt>推文 ID</dt><dd>{escape_html(tweet_id)}</dd>"
        f"<dt>對應影片</dt><dd>{escape_html(sidecar.video_relative)}</dd></dl>"
        f"<article>{escape_html(content)}</article>{image}"
        f'<p><a href="{escape_html(url)}" rel="noopener noreferrer">查看 X 原始推文</a></p>'
        "<footer>由 NASSAV : X 下載器儲存。發文者不一定是影片原創作者。</footer>"
        "</body></html>"
    )

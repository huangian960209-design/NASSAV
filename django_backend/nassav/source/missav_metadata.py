"""Read supplemental metadata from MissAV detail rows, without network access."""

import re
from urllib.parse import urlsplit

from bs4 import BeautifulSoup
from nassav.genre_identity import traditional_genre


def parse_missav_metadata(html: str) -> dict:
    """Ignore navigation/recommendations and never infer absent fields."""
    soup = BeautifulSoup(html, "html.parser")
    metadata: dict = {}
    for row in soup.select("div.text-secondary"):
        label = row.find("span", recursive=False)
        if label is None:
            continue
        heading = label.get_text(strip=True).rstrip(":：").lower()
        date = row.find("time", datetime=True)
        if date and heading in {"发行日期", "發行日期", "release date", "配信開始日"}:
            value = str(date.get("datetime", ""))[:10]
            if re.fullmatch(r"\d{4}-\d{2}-\d{2}", value):
                metadata["release_date"] = value
        for link in row.select("a[href]"):
            path = urlsplit(str(link.get("href", ""))).path
            name = link.get_text(" ", strip=True)
            if not name:
                continue
            if re.search(r"/(?:genres|tags)/[^/]+/?$", path):
                name = traditional_genre(name)
                values = metadata.setdefault("genres", [])
                if name not in values:
                    values.append(name)
            elif re.search(r"/actresses/[^/]+/?$", path):
                values = metadata.setdefault("actors", [])
                if name not in values:
                    values.append(name)
            else:
                for segment, field in (
                    ("makers", "studio"),
                    ("labels", "label"),
                    ("series", "series"),
                    ("directors", "director"),
                ):
                    if re.search(rf"/{segment}/[^/]+/?$", path):
                        metadata.setdefault(field, name)
    return metadata

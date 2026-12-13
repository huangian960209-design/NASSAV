"""把中文名、日文漢字和讀音折成可互相對上的姓名形式。"""

from __future__ import annotations

import unicodedata
from functools import lru_cache
from itertools import product
from pathlib import Path

import pykakasi

_DATA_DIR = Path(__file__).resolve().parent / "data"
_KAKASI = pykakasi.kakasi()


def _load_translate(filename: str) -> dict[int, str]:
    text = (_DATA_DIR / filename).read_text(encoding="utf-8").strip()
    chars = list(text)
    if len(chars) % 2:
        raise ValueError(f"{filename} 的字對長度必須是偶數")
    return {ord(chars[index]): chars[index + 1] for index in range(0, len(chars), 2)}


_CN_TO_JP = str.maketrans(_load_translate("cn_to_jp_kanji.txt"))
_TW_TO_JP = str.maketrans(_load_translate("tw_to_jp_kanji.txt"))


def fold_name(value: object) -> str:
    """去掉空白，並把簡體、繁體漢字折成日文新字體，片假名折成平假名。"""
    text = unicodedata.normalize("NFKC", str(value or "")).strip()
    text = "".join(text.split())
    text = text.translate(_CN_TO_JP).translate(_TW_TO_JP)
    folded = []
    for char in text:
        code = ord(char)
        if 0x30A1 <= code <= 0x30F6:
            folded.append(chr(code - 0x60))
        else:
            folded.append(char)
    return "".join(folded).casefold()


def _piece(part: dict[str, str], key: str) -> str:
    if key == "hira":
        reading = str(part.get("hira") or "").strip()
        if reading:
            return fold_name(reading)
    return fold_name(part.get("orig") or "")


@lru_cache(maxsize=4096)
def _name_forms(text: str) -> frozenset[str]:
    parts = [
        part for part in _KAKASI.convert(text) if str(part.get("orig") or "").strip()
    ]
    forms = {text}
    if not parts:
        return frozenset(forms)
    forms.add("".join(_piece(part, "orig") for part in parts))
    forms.add("".join(_piece(part, "hira") for part in parts))
    if len(parts) >= 2:
        forms.add(
            _piece(parts[0], "orig")
            + "".join(_piece(part, "hira") for part in parts[1:])
        )
    if len(parts) <= 4:
        choices = []
        for part in parts:
            options = {_piece(part, "orig"), _piece(part, "hira")}
            choices.append(tuple(option for option in options if option))
        for combo in product(*choices):
            forms.add("".join(combo))
    return frozenset(form for form in forms if len(form) >= 2)


def name_forms(value: object) -> frozenset[str]:
    text = fold_name(value)
    if len(text) < 2:
        return frozenset()
    return _name_forms(text)


def names_match(left: object, right: object) -> bool:
    return bool(name_forms(left) & name_forms(right))


def match_actors(names: list[str], *, limit: int = 20):
    """在已有作品的演員裡，用中文名、日文漢字或讀音找出同一人。"""
    from django.db.models import Count

    from nassav.models import Actor

    query_forms: set[str] = set()
    for name in names:
        query_forms |= name_forms(name)
    if not query_forms:
        return []

    found = []
    actors = (
        Actor.objects.annotate(resource_count=Count("resources"))
        .filter(resource_count__gt=0)
        .order_by("name")
    )
    for actor in actors:
        forms: set[str] = set()
        for value in (actor.name, actor.name_zh, actor.name_en):
            forms |= name_forms(value)
        if forms & query_forms:
            found.append(actor)
            if len(found) >= limit:
                break
    return found

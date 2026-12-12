"""Normalize script variants while preserving distinct category meanings."""

from functools import lru_cache
from typing import Any, cast
import unicodedata
import re

from opencc import OpenCC


@lru_cache(maxsize=1)
def _converter():
    return OpenCC("s2tw")


def traditional_genre(name: str) -> str:
    name = unicodedata.normalize("NFC", str(name)).strip()
    if re.search(r"[\u3040-\u30ff]", name):
        return name
    return _converter().convert(name)


def resolve_genre(name: str):
    """Reuse the existing traditional category ID; don't guess synonyms."""
    from nassav.models import Genre

    name = traditional_genre(name)
    manager = cast(Any, Genre).objects
    genre = manager.filter(name=name).first()
    if genre is not None:
        return genre
    for existing in manager.order_by("pk"):
        if traditional_genre(existing.name) == name:
            existing.name = name
            existing.save(update_fields=["name"])
            return existing
    genre, _ = manager.get_or_create(name=name)
    return genre


def genre_search(queryset, name: str):
    name = traditional_genre(name)
    ids = [
        pk
        for pk, value in queryset.values_list("pk", "name")
        if name.casefold() in traditional_genre(value).casefold()
    ]
    return queryset.filter(pk__in=ids)

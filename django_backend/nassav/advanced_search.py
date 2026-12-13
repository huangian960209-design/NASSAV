"""Parse advanced resource list search strings (AND / exclude / field prefixes)."""

from __future__ import annotations

import shlex
from dataclasses import dataclass, field

from django.db.models import Q, QuerySet


@dataclass
class ParsedAdvancedSearch:
    include_terms: list[str] = field(default_factory=list)
    exclude_terms: list[str] = field(default_factory=list)
    genres: list[str] = field(default_factory=list)
    actors: list[str] = field(default_factory=list)
    publishers: list[str] = field(default_factory=list)


def parse_advanced_search(raw: str | None) -> ParsedAdvancedSearch:
    text = str(raw or "").strip()
    if not text:
        return ParsedAdvancedSearch()

    try:
        tokens = shlex.split(text, posix=True)
    except ValueError:
        tokens = text.split()

    parsed = ParsedAdvancedSearch()
    for token in tokens:
        if not token:
            continue
        if token.startswith("-") and len(token) > 1:
            parsed.exclude_terms.append(token[1:])
            continue
        if token.startswith("#") and len(token) > 1:
            parsed.genres.append(token[1:])
            continue

        lowered = token.lower()
        if lowered.startswith("actor:") and len(token) > len("actor:"):
            parsed.actors.append(token.split(":", 1)[1])
            continue
        if lowered.startswith("publisher:") and len(token) > len("publisher:"):
            parsed.publishers.append(token.split(":", 1)[1])
            continue
        if lowered.startswith("genre:") and len(token) > len("genre:"):
            parsed.genres.append(token.split(":", 1)[1])
            continue

        parsed.include_terms.append(token)

    return parsed


def _term_match_q(term: str) -> Q:
    needle = str(term or "").strip()
    return (
        Q(original_title__icontains=needle)
        | Q(source_title__icontains=needle)
        | Q(translated_title__icontains=needle)
        | Q(user_note__icontains=needle)
        | Q(avid__icontains=needle)
    )


def apply_parsed_advanced_search(
    qs: QuerySet, parsed: ParsedAdvancedSearch
) -> QuerySet:
    for term in parsed.include_terms:
        needle = str(term or "").strip()
        if needle:
            qs = qs.filter(_term_match_q(needle))

    for term in parsed.exclude_terms:
        needle = str(term or "").strip()
        if needle:
            qs = qs.filter(~_term_match_q(needle))

    for genre_name in parsed.genres:
        name = str(genre_name or "").strip()
        if name:
            qs = qs.filter(genres__name__icontains=name).distinct()

    for actor_name in parsed.actors:
        name = str(actor_name or "").strip()
        if name:
            qs = qs.filter(actors__name__icontains=name).distinct()

    for publisher_name in parsed.publishers:
        name = str(publisher_name or "").strip()
        if name:
            qs = qs.filter(publishers__name__icontains=name).distinct()

    return qs

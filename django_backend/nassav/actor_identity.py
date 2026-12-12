"""Resolve explicit actor names and aliases without fuzzy person matching."""

from typing import Any, cast

from django.db.models import Q

from nassav.actor_name_match import fold_name
from nassav.models import Actor, ActorSourceMapping
from nassav.source.jable_actor_mapping import extract_actor_aliases


def matching_actor_ids(name: str) -> list[int]:
    aliases = extract_actor_aliases(name)
    terms = {fold_name(value) for value in aliases or [name]} - {""}
    scores = {}
    for actor in cast(Any, Actor).objects.all():
        fields = {
            fold_name(value) for value in (actor.name, actor.name_zh, actor.name_en)
        } - {""}
        score = len(fields & terms)
        if score:
            scores[actor.pk] = score
    for mapping in cast(Any, ActorSourceMapping).objects.filter(is_active=True):
        values = [mapping.source_actor_name, *(mapping.aliases or [])]
        if any(fold_name(value) in terms for value in values):
            scores.setdefault(mapping.actor_id, 1)
    if not scores:
        return []
    best = max(scores.values())
    return sorted(pk for pk, score in scores.items() if score == best)


def resolve_actor(name: str):
    """Only reuse an unambiguous identity; never choose an arbitrary person."""
    name = str(name).strip()
    ids = matching_actor_ids(name)
    if len(ids) == 1:
        return cast(Any, Actor).objects.get(pk=ids[0])
    actor, _ = cast(Any, Actor).objects.get_or_create(name=name)
    return actor


def actor_search(queryset, name: str):
    ids = matching_actor_ids(name)
    exact = queryset.filter(pk__in=ids)
    if exact.exists():
        return exact
    return queryset.filter(
        cast(Any, Q(name__icontains=name))
        | Q(name_zh__icontains=name)
        | Q(name_en__icontains=name)
    )

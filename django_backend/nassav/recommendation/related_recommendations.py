"""Local related works for a resource detail page (library scope, not Jable recall)."""

from __future__ import annotations

from dataclasses import dataclass

from django.db.models import Count, Q, QuerySet

from nassav.models import AVResource
from nassav.serializers import ResourceSummarySerializer


class RelatedResourceNotFoundError(Exception):
    pass


@dataclass(frozen=True)
class RelatedSectionSpec:
    section_id: str
    title: str


RELATED_SECTIONS: tuple[RelatedSectionSpec, ...] = (
    RelatedSectionSpec("series", "同系列"),
    RelatedSectionSpec("actor", "同演員"),
    RelatedSectionSpec("publisher", "同發行商"),
    RelatedSectionSpec("genre", "相似類別"),
)

DEFAULT_SECTION_LIMIT = 12
MAX_SECTION_LIMIT = 24


def build_related_works(
    avid: str,
    *,
    per_section_limit: int = DEFAULT_SECTION_LIMIT,
) -> dict:
    normalized_avid = str(avid or "").strip().upper()
    if not normalized_avid:
        raise RelatedResourceNotFoundError("缺少 avid")

    limit = max(
        1, min(int(per_section_limit or DEFAULT_SECTION_LIMIT), MAX_SECTION_LIMIT)
    )

    resource = (
        AVResource.objects.prefetch_related("actors", "genres", "publishers")
        .filter(avid__iexact=normalized_avid)
        .first()
    )
    if resource is None:
        raise RelatedResourceNotFoundError(f"资源 {normalized_avid} 不存在")

    seen_avids: set[str] = {resource.avid.upper()}
    sections: list[dict] = []

    for spec in RELATED_SECTIONS:
        queryset = _section_queryset(resource, spec.section_id)
        if queryset is None:
            continue
        picked: list[AVResource] = []
        batch: list[AVResource] = list(queryset[: limit * 3])
        for candidate in batch:
            key = candidate.avid.upper()
            if key in seen_avids:
                continue
            seen_avids.add(key)
            picked.append(candidate)
            if len(picked) >= limit:
                break
        if not picked:
            continue
        sections.append(
            {
                "id": spec.section_id,
                "title": spec.title,
                "items": ResourceSummarySerializer(picked, many=True).data,
            }
        )

    return {
        "avid": resource.avid,
        "sections": sections,
        "summary": {
            "section_count": len(sections),
            "item_count": sum(len(section["items"]) for section in sections),
            "per_section_limit": limit,
        },
    }


def _section_queryset(
    resource: AVResource,
    section_id: str,
) -> QuerySet[AVResource] | None:
    base = AVResource.objects.prefetch_related("genres").exclude(pk=resource.pk)
    ordering = ("-file_exists", "-release_date", "-metadata_updated_at")

    if section_id == "series":
        series_name = _series_name(resource)
        if not series_name:
            return None
        return base.filter(metadata__series=series_name).order_by(*ordering)

    if section_id == "actor":
        actor_ids = list(resource.actors.values_list("pk", flat=True))
        if not actor_ids:
            return None
        actor_filter = Q(actors__in=actor_ids)
        return (
            base.filter(actors__in=actor_ids)
            .annotate(shared_actor_count=Count("actors", filter=actor_filter))
            .order_by("-file_exists", "-shared_actor_count", *ordering[1:])
            .distinct()
        )

    if section_id == "publisher":
        publisher_ids = list(resource.publishers.values_list("pk", flat=True))
        if not publisher_ids:
            return None
        publisher_filter = Q(publishers__in=publisher_ids)
        return (
            base.filter(publishers__in=publisher_ids)
            .annotate(
                shared_publisher_count=Count("publishers", filter=publisher_filter)
            )
            .order_by("-file_exists", "-shared_publisher_count", *ordering[1:])
            .distinct()
        )

    if section_id == "genre":
        genre_ids = list(resource.genres.values_list("pk", flat=True))
        if not genre_ids:
            return None
        genre_filter = Q(genres__in=genre_ids)
        return (
            base.filter(genres__in=genre_ids)
            .annotate(shared_genre_count=Count("genres", filter=genre_filter))
            .order_by("-file_exists", "-shared_genre_count", *ordering[1:])
            .distinct()
        )

    return None


def _series_name(resource: AVResource) -> str:
    metadata = resource.metadata if isinstance(resource.metadata, dict) else {}
    series = str(metadata.get("series") or "").strip()
    return series

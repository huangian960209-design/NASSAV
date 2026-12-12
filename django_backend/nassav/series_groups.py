"""依 metadata.series 聚合系列列表。"""

from __future__ import annotations

import zlib
from typing import Any

from django.core.paginator import Paginator
from django.db.models import Count

from nassav.models import AVResource


def series_key_id(name: str) -> int:
    normalized = str(name or "").strip()
    if not normalized:
        return 0
    return zlib.crc32(normalized.encode("utf-8")) & 0x7FFFFFFF


def _non_empty_series_queryset():
    return (
        AVResource.objects.exclude(metadata__isnull=True)
        .exclude(metadata__series__isnull=True)
        .exclude(metadata__series="")
    )


def _aggregated_queryset(*, search: str = ""):
    qs = _non_empty_series_queryset().values("metadata__series").annotate(
        resource_count=Count("id")
    )
    if search:
        qs = qs.filter(metadata__series__icontains=search)
    return qs


def find_series_name_by_id(series_id: int) -> str | None:
    if series_id <= 0:
        return None
    for row in _aggregated_queryset().iterator():
        name = str(row.get("metadata__series") or "").strip()
        if name and series_key_id(name) == series_id:
            return name
    return None


def list_series_groups(
    *,
    page: int = 1,
    page_size: int = 20,
    order_by: str = "count",
    order: str = "desc",
    search: str = "",
    series_id: int | None = None,
) -> tuple[list[dict[str, Any]], dict[str, int]]:
    qs = _aggregated_queryset(search=search.strip())

    if series_id is not None and series_id > 0:
        name = find_series_name_by_id(series_id)
        if not name:
            return [], {"total": 0, "page": 1, "page_size": page_size, "pages": 0}
        qs = qs.filter(metadata__series=name)

    if order_by == "name":
        qs = qs.order_by(
            "metadata__series" if order == "asc" else "-metadata__series"
        )
    elif order == "asc":
        qs = qs.order_by("resource_count", "metadata__series")
    else:
        qs = qs.order_by("-resource_count", "metadata__series")

    paginator = Paginator(qs, page_size)
    page_obj = paginator.get_page(page)
    data = []
    for row in page_obj.object_list:
        name = str(row.get("metadata__series") or "").strip()
        if not name:
            continue
        data.append(
            {
                "id": series_key_id(name),
                "name": name,
                "resource_count": int(row.get("resource_count") or 0),
            }
        )
    pagination = {
        "total": paginator.count,
        "page": page_obj.number,
        "page_size": page_size,
        "pages": paginator.num_pages,
    }
    return data, pagination

"""Weighted random resource pick within the current filter scope."""

from __future__ import annotations

import random
from typing import Any

from nassav.models import AVResource

# Keep in sync with vue_frontend/src/lib/random-pick.js
PICK_WEIGHTS = {
    "unwatched": 2.0,
    "watched": 0.35,
    "favorite": 1.6,
    "rating_per_star": 0.45,
    "downloaded": 1.15,
    "not_downloaded": 0.85,
}

DEFAULT_POOL_SIZE = 500
MAX_POOL_SIZE = 2000


def compute_resource_pick_weight(resource: AVResource) -> float:
    weight = 1.0
    if resource.watched:
        weight *= PICK_WEIGHTS["watched"]
    else:
        weight *= PICK_WEIGHTS["unwatched"]
    if resource.is_favorite:
        weight *= PICK_WEIGHTS["favorite"]
    rating = int(getattr(resource, "rating", 0) or 0)
    if rating >= 1:
        weight *= 1 + rating * PICK_WEIGHTS["rating_per_star"]
    if resource.file_exists:
        weight *= PICK_WEIGHTS["downloaded"]
    else:
        weight *= PICK_WEIGHTS["not_downloaded"]
    return max(weight, 0.01)


def _parse_pool_size(raw) -> int:
    try:
        size = int(raw or DEFAULT_POOL_SIZE)
    except (TypeError, ValueError):
        size = DEFAULT_POOL_SIZE
    return max(1, min(size, MAX_POOL_SIZE))


def random_pick_resource(
    qs, *, pool_size: int = DEFAULT_POOL_SIZE
) -> tuple[AVResource | None, dict[str, Any]]:
    """Pick one resource from queryset using weighted random over a random pool."""
    total = qs.count()
    if total == 0:
        return None, {"total": 0, "pool_size": 0}

    effective_pool = min(_parse_pool_size(pool_size), total)
    pool = list(
        qs.order_by("?")[:effective_pool].only(
            "pk",
            "avid",
            "watched",
            "is_favorite",
            "rating",
            "file_exists",
        )
    )
    if not pool:
        return None, {"total": total, "pool_size": 0}

    weights = [compute_resource_pick_weight(item) for item in pool]
    chosen = random.choices(pool, weights=weights, k=1)[0]
    full = qs.model.objects.prefetch_related("genres").get(pk=chosen.pk)
    return full, {"total": total, "pool_size": len(pool)}

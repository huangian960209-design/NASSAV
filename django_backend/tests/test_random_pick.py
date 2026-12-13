"""Weighted random resource pick tests."""

import pytest
from nassav.random_pick import compute_resource_pick_weight
from nassav.services import pick_random_resource


@pytest.mark.django_db
def test_compute_resource_pick_weight_prefers_unwatched_and_rating(resource_factory):
    unwatched = resource_factory(
        avid="PICK-A", watched=False, rating=0, is_favorite=False
    )
    watched_plain = resource_factory(
        avid="PICK-B", watched=True, rating=0, is_favorite=False
    )
    assert compute_resource_pick_weight(unwatched) > compute_resource_pick_weight(
        watched_plain
    )

    rated = resource_factory(avid="PICK-C", watched=False, rating=4, is_favorite=False)
    assert compute_resource_pick_weight(rated) > compute_resource_pick_weight(unwatched)


@pytest.mark.django_db
def test_pick_random_resource_respects_filters(resource_factory):
    resource_factory(avid="KEEP-1", watched=False)
    resource_factory(avid="SKIP-1", watched=True)

    picked, meta = pick_random_resource({"watched": "false"})
    assert picked is not None
    assert picked.avid == "KEEP-1"
    assert meta["total"] == 1


@pytest.mark.django_db
def test_pick_random_resource_empty_scope(resource_factory):
    resource_factory(avid="ONLY-WATCHED", watched=True)
    picked, meta = pick_random_resource({"watched": "false"})
    assert picked is None
    assert meta["total"] == 0

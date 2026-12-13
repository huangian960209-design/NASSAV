from datetime import date

import pytest

from nassav.actor_filters import (
    birthday_for_age,
    birthday_range_for_ages,
    five_step_bucket,
    parse_five_step_interval,
)
from nassav.actor_profile import age_years


def test_five_step_interval_rejects_misaligned_ranges():
    assert parse_five_step_interval("20-24") == (20, 24)
    assert parse_five_step_interval("160-164") == (160, 164)
    assert parse_five_step_interval("21-25") is None
    assert parse_five_step_interval("20-25") is None
    assert parse_five_step_interval("abc") is None


def test_birthday_range_matches_age_years():
    today = date(2026, 10, 24)
    earliest, latest = birthday_range_for_ages(20, 24, today)
    assert age_years(latest, today) == 20
    assert age_years(earliest, today) == 24
    day_before = date.fromordinal(earliest.toordinal() - 1)
    assert age_years(day_before, today) == 25


def test_bucket_aligns_to_five():
    assert five_step_bucket(20) == (20, 24)
    assert five_step_bucket(24) == (20, 24)
    assert five_step_bucket(161) == (160, 164)


@pytest.mark.django_db
def test_actor_list_filters_cup_age_and_height(
    api_client, actor_factory, resource_factory
):
    today_actor = actor_factory(
        name="區間內",
        cup_size="D",
        birthday=birthday_for_age(22),
        height_cm=161,
    )
    other = actor_factory(
        name="區間外",
        cup_size="G",
        birthday=birthday_for_age(31),
        height_cm=150,
    )
    no_profile = actor_factory(name="沒資料")
    for actor, avid in (
        (today_actor, "FLT-1"),
        (other, "FLT-2"),
        (no_profile, "FLT-3"),
    ):
        resource = resource_factory(avid=avid, original_title=actor.name)
        resource.actors.add(actor)

    listed = api_client.get(
        "/nassav/api/actors/",
        {"cup_size": "d", "age": "20-24", "height": "160-164", "page_size": 50},
    )
    assert listed.status_code == 200
    names = [item["name"] for item in listed.json()["data"]]
    assert names == ["區間內"]

    invalid = api_client.get("/nassav/api/actors/", {"age": "21-25"})
    assert invalid.status_code == 400


@pytest.mark.django_db
def test_actor_filter_facets_skip_empty_profiles(
    api_client, actor_factory, resource_factory
):
    kept = actor_factory(
        name="有資料",
        cup_size="e",
        birthday=birthday_for_age(27),
        height_cm=158,
    )
    empty = actor_factory(name="空白")
    unused = actor_factory(
        name="沒作品", cup_size="A", birthday=birthday_for_age(22), height_cm=170
    )
    resource = resource_factory(avid="FAC-1", original_title="有資料")
    resource.actors.add(kept)
    resource_factory(avid="FAC-2", original_title="空白").actors.add(empty)

    response = api_client.get("/nassav/api/actors/facets")
    assert response.status_code == 200
    data = response.json()["data"]
    assert data["cup_sizes"] == [{"value": "E", "label": "E"}]
    assert data["ages"] == [{"value": "25-29", "label": "25–29 歲"}]
    assert data["heights"] == [{"value": "155-159", "label": "155–159 cm"}]
    assert unused.name == "沒作品"

"""演員個人資料 API。

運行方式：
    uv run pytest tests/test_actor_profile.py -v
"""

from datetime import date

import pytest

from nassav.actor_cup import estimate_cup_from_measurements
from nassav.actor_profile import age_years, zodiac_name


def test_estimate_cup_uses_waist_plus_underbust_gap():
    assert estimate_cup_from_measurements(89, 60) == "G"
    assert estimate_cup_from_measurements(88, 59) == "G"
    assert estimate_cup_from_measurements(83.7, 69.2) == "A"
    assert estimate_cup_from_measurements(89, None) == ""


def test_zodiac_and_age_for_known_birthday():
    birthday = date(1988, 5, 24)
    assert zodiac_name(birthday) == "雙子座"
    assert age_years(birthday, today=date(2026, 10, 24)) == 38


@pytest.mark.django_db
def test_update_actor_profile(api_client, actor_factory):
    actor = actor_factory(name="資料演員")
    response = api_client.put(
        f"/nassav/api/actors/{actor.id}/profile",
        {
            "birthday": "1988-05-24",
            "height_cm": 163,
            "bust_cm": 88,
            "waist_cm": 59,
            "hip_cm": 94,
            "cup_size": "e",
            "name_zh": "彌生美月",
            "name_en": "Mizuki Yayoi",
            "catalog_work_count": 262,
            "catalog_photo_count": 570,
        },
        format="json",
    )
    assert response.status_code == 200
    profile = response.json()["data"]
    assert profile["birthday"] == "1988-05-24"
    assert profile["zodiac"] == "雙子座"
    assert profile["age"] == age_years(date(1988, 5, 24))
    assert profile["height_cm"] == 163
    assert profile["bust_cm"] == 88
    assert profile["waist_cm"] == 59
    assert profile["hip_cm"] == 94
    assert profile["cup_size"] == "E"
    assert profile["name_zh"] == "彌生美月"
    assert profile["name_en"] == "Mizuki Yayoi"
    assert profile["catalog_work_count"] == 262
    assert profile["catalog_photo_count"] == 570

    listed = api_client.get("/nassav/api/actors/", {"id": actor.id})
    assert listed.json()["data"][0]["profile"]["cup_size"] == "E"


@pytest.mark.django_db
def test_clear_and_reject_actor_profile(api_client, actor_factory):
    actor = actor_factory(name="清空演員", height_cm=160, cup_size="C")
    cleared = api_client.put(
        f"/nassav/api/actors/{actor.id}/profile",
        {"height_cm": None, "cup_size": ""},
        format="json",
    )
    assert cleared.status_code == 200
    assert cleared.json()["data"]["height_cm"] is None
    assert cleared.json()["data"]["cup_size"] == ""

    rejected = api_client.put(
        f"/nassav/api/actors/{actor.id}/profile",
        {"height_cm": 20},
        format="json",
    )
    assert rejected.status_code == 400
    actor.refresh_from_db()
    assert actor.height_cm is None

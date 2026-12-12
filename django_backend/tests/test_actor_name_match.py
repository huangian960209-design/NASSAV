"""中日文演員姓名對照。

運行方式：
    uv run pytest tests/test_actor_name_match.py -v
"""

import pytest

from nassav.actor_name_match import fold_name, names_match


def test_chinese_kanji_matches_japanese_kana_name():
    assert names_match("庵姬花", "庵ひめか")
    assert "庵ひめか" in fold_name("庵ひめか")


def test_traditional_and_shinjitai_share_a_form():
    assert names_match("彌生美月", "弥生美月")
    assert names_match("五日市芽依", "五日市芽依")


def test_unrelated_names_do_not_match():
    assert not names_match("庵姬花", "橋本有菜")
    assert not names_match("花", "庵ひめか")


@pytest.mark.django_db
def test_match_endpoint_finds_kana_actor(api_client, actor_factory, resource_factory):
    actor = actor_factory(name="庵ひめか")
    other = actor_factory(name="橋本有菜")
    resource = resource_factory(avid="HMN-001")
    resource.actors.add(actor, other)

    response = api_client.get("/nassav/api/actors/match", {"name": "庵姬花"})

    assert response.status_code == 200
    payload = response.json()
    assert payload["code"] == 200
    assert [item["id"] for item in payload["data"]] == [actor.id]
    assert payload["data"][0]["name"] == "庵ひめか"

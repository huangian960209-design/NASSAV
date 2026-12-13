import pytest

from nassav.advanced_search import parse_advanced_search


def test_parse_advanced_search_tokens():
    parsed = parse_advanced_search(
        'foo bar -spam #中出 actor:三上 publisher:S1 "quoted phrase"'
    )
    assert parsed.include_terms == ["foo", "bar", "quoted phrase"]
    assert parsed.exclude_terms == ["spam"]
    assert parsed.genres == ["中出"]
    assert parsed.actors == ["三上"]
    assert parsed.publishers == ["S1"]


@pytest.mark.django_db
def test_resources_advanced_search_and_exclude(
    api_client, resource_factory, actor_factory, genre_factory
):
    from nassav.models import Publisher

    actor = actor_factory(name="三上悠亜")
    genre = genre_factory(name="中出し")
    publisher = Publisher.objects.create(name="S1 NO.1 STYLE")

    match = resource_factory(
        avid="ADV-001",
        original_title="alpha beta lesson",
        translated_title="",
    )
    match.actors.add(actor)
    match.genres.add(genre)
    match.publishers.add(publisher)

    resource_factory(avid="ADV-002", original_title="alpha only")
    resource_factory(avid="ADV-003", original_title="beta spam title")

    and_resp = api_client.get("/nassav/api/resources", {"search": "alpha beta"})
    assert and_resp.status_code == 200
    and_avids = {item["avid"] for item in and_resp.json()["data"]}
    assert and_avids == {"ADV-001"}

    exclude_resp = api_client.get("/nassav/api/resources", {"search": "alpha -spam"})
    assert exclude_resp.status_code == 200
    exclude_avids = {item["avid"] for item in exclude_resp.json()["data"]}
    assert exclude_avids == {"ADV-001", "ADV-002"}

    hash_resp = api_client.get("/nassav/api/resources", {"search": "#中出"})
    assert hash_resp.status_code == 200
    assert [item["avid"] for item in hash_resp.json()["data"]] == ["ADV-001"]

    actor_resp = api_client.get("/nassav/api/resources", {"search": "actor:三上"})
    assert actor_resp.status_code == 200
    assert [item["avid"] for item in actor_resp.json()["data"]] == ["ADV-001"]

    publisher_resp = api_client.get("/nassav/api/resources", {"search": "publisher:S1"})
    assert publisher_resp.status_code == 200
    assert [item["avid"] for item in publisher_resp.json()["data"]] == ["ADV-001"]

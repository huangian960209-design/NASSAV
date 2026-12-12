"""Explicit actor identity and publisher detail navigation regressions."""

import pytest
from django.core.management import call_command

from nassav.actor_identity import resolve_actor
from nassav.models import Actor, Publisher
from nassav.resource_persistence import DjangoResourcePersistence
from nassav.resource_production import apply_user_production


@pytest.mark.django_db
def test_actor_alias_reuses_existing_profile(
    api_client, actor_factory, resource_factory
):
    actor = actor_factory(name="月野かすみ", name_zh="月野香澄")
    old = resource_factory(avid="IDENT-001")
    old.actors.add(actor)
    resource = resource_factory(avid="IDENT-002")
    alias = "月野香澄 (月野かすみ)"
    DjangoResourcePersistence()._associate_actors(resource, [alias])
    apply_user_production(resource, {"actors": [alias]})
    assert list(resource.actors.all()) == [actor]
    assert Actor.objects.count() == 1
    response = api_client.get("/nassav/api/actors", {"search": alias, "page_size": 1})
    assert response.json()["data"][0]["id"] == actor.pk


@pytest.mark.django_db
def test_repair_rebinds_only_selected_resource(actor_factory, resource_factory):
    canonical = actor_factory(name="月野かすみ", name_zh="月野香澄")
    duplicate = actor_factory(name="月野香澄 (月野かすみ)")
    resource = resource_factory(avid="IDENT-003")
    resource.actors.add(duplicate)
    call_command("repair_actor_links", avid=[resource.avid], apply=False)
    assert list(resource.actors.all()) == [duplicate]
    call_command("repair_actor_links", avid=[resource.avid], apply=True)
    assert list(resource.actors.all()) == [canonical]
    assert Actor.objects.filter(pk=duplicate.pk).exists()


@pytest.mark.django_db
def test_ambiguous_actor_alias_does_not_choose_someone(actor_factory):
    actor_factory(name="甲", name_zh="同名")
    actor_factory(name="乙", name_zh="同名")
    assert resolve_actor("同名").name == "同名"


@pytest.mark.django_db
def test_publisher_navigation_prefers_full_name_over_popular_prefix(
    api_client, resource_factory
):
    publisher = Publisher.objects.create(name="FALENOTUBE")
    other = Publisher.objects.create(name="FALENO TUBE原作コラボ")
    current = resource_factory(
        avid="IDENT-004", metadata={"studio": "FALENO TUBE", "label": publisher.name}
    )
    current.publishers.add(publisher)
    resource_factory(avid="IDENT-005").publishers.add(other)
    resource_factory(avid="IDENT-006").publishers.add(other)
    response = api_client.get(
        "/nassav/api/publishers", {"search": "FALENO TUBE", "page_size": 1}
    )
    target = response.json()["data"][0]
    assert target["id"] == publisher.pk
    response = api_client.get("/nassav/api/resources", {"publisher": target["id"]})
    assert {row["avid"] for row in response.json()["data"]} == {current.avid}

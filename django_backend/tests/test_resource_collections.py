import pytest


@pytest.mark.django_db
def test_collections_crud_and_membership(api_client, resource_factory):
    resource_factory(avid="COL-001", original_title="One")
    resource_factory(avid="COL-002", original_title="Two")

    create = api_client.post(
        "/nassav/api/collections",
        {"name": "待看", "description": "之後再看"},
        format="json",
    )
    assert create.status_code == 201
    collection_id = create.json()["data"]["id"]

    dup = api_client.post(
        "/nassav/api/collections",
        {"name": "待看"},
        format="json",
    )
    assert dup.status_code == 409

    add1 = api_client.post(
        f"/nassav/api/collections/{collection_id}/items",
        {"avid": "COL-001"},
        format="json",
    )
    assert add1.status_code == 201
    assert add1.json()["data"]["added"] is True

    add_dup = api_client.post(
        f"/nassav/api/collections/{collection_id}/items",
        {"avid": "COL-001"},
        format="json",
    )
    assert add_dup.status_code == 200
    assert add_dup.json()["data"]["added"] is False

    api_client.post(
        f"/nassav/api/collections/{collection_id}/items",
        {"avid": "COL-002"},
        format="json",
    )

    detail = api_client.get(f"/nassav/api/collections/{collection_id}")
    assert detail.status_code == 200
    items = detail.json()["data"]["items"]
    assert [entry["resource"]["avid"] for entry in items] == ["COL-001", "COL-002"]

    membership = api_client.get(
        "/nassav/api/resource/collection-membership",
        {"avid": "COL-001"},
    )
    assert membership.status_code == 200
    assert membership.json()["data"]["collection_ids"] == [collection_id]

    reorder = api_client.put(
        f"/nassav/api/collections/{collection_id}/items/reorder",
        {"avids": ["COL-002", "COL-001"]},
        format="json",
    )
    assert reorder.status_code == 200
    reordered = [entry["resource"]["avid"] for entry in reorder.json()["data"]["items"]]
    assert reordered == ["COL-002", "COL-001"]

    remove = api_client.delete(
        f"/nassav/api/collections/{collection_id}/items",
        {"avid": "COL-002"},
        format="json",
    )
    assert remove.status_code == 200

    listing = api_client.get("/nassav/api/collections")
    assert listing.status_code == 200
    row = next(item for item in listing.json()["data"] if item["id"] == collection_id)
    assert row["item_count"] == 1

    delete = api_client.delete(f"/nassav/api/collections/{collection_id}")
    assert delete.status_code == 200
    assert api_client.get(f"/nassav/api/collections/{collection_id}").status_code == 404


@pytest.mark.django_db
def test_collection_can_store_distinct_clips(api_client, resource_factory):
    resource_factory(avid="CLIP-001", original_title="Clip")
    create = api_client.post("/nassav/api/collections", {"name": "精華"}, format="json")
    collection_id = create.json()["data"]["id"]

    first = api_client.post(
        f"/nassav/api/collections/{collection_id}/items",
        {"avid": "CLIP-001", "clip_start": 120, "clip_end": 420},
        format="json",
    )
    assert first.status_code == 201
    assert first.json()["data"]["item"]["clip_start"] == 120
    assert first.json()["data"]["item"]["clip_end"] == 420

    second = api_client.post(
        f"/nassav/api/collections/{collection_id}/items",
        {"avid": "CLIP-001", "clip_start": 900.2, "clip_end": 960.2},
        format="json",
    )
    assert second.status_code == 201

    duplicate = api_client.post(
        f"/nassav/api/collections/{collection_id}/items",
        {"avid": "CLIP-001", "clip_start": 120, "clip_end": 420},
        format="json",
    )
    assert duplicate.status_code == 200
    assert duplicate.json()["data"]["added"] is False

    whole = api_client.post(
        f"/nassav/api/collections/{collection_id}/items",
        {"avid": "CLIP-001"},
        format="json",
    )
    assert whole.status_code == 201

    membership = api_client.get(
        "/nassav/api/resource/collection-membership",
        {"avid": "CLIP-001"},
    )
    data = membership.json()["data"]
    assert data["collection_ids"] == [collection_id]
    assert len(data["clips"]) == 2

    detail = api_client.get(f"/nassav/api/collections/{collection_id}")
    assert len(detail.json()["data"]["items"]) == 3

    remove_clip = api_client.delete(
        f"/nassav/api/collections/{collection_id}/items",
        {"avid": "CLIP-001", "clip_start": 120, "clip_end": 420},
        format="json",
    )
    assert remove_clip.status_code == 200
    remaining = api_client.get(f"/nassav/api/collections/{collection_id}").json()[
        "data"
    ]["items"]
    assert len(remaining) == 2
    assert any(item["clip_start"] is None for item in remaining)


@pytest.mark.django_db
def test_collection_shares_library_and_x_videos(api_client, resource_factory):
    from nassav.models import XVideo

    resource_factory(avid="MIX-001", original_title="Library")
    video = XVideo.objects.create(
        relative_path="alice/shared.mp4",
        title="一起看",
        file_exists=True,
        duration=80,
    )
    create = api_client.post("/nassav/api/collections", {"name": "共用"}, format="json")
    collection_id = create.json()["data"]["id"]

    library = api_client.post(
        f"/nassav/api/collections/{collection_id}/items",
        {"avid": "MIX-001"},
        format="json",
    )
    assert library.status_code == 201
    x_clip = api_client.post(
        f"/nassav/api/collections/{collection_id}/items",
        {"avid": f"x:{video.id}", "clip_start": 10, "clip_end": 30},
        format="json",
    )
    assert x_clip.status_code == 201

    detail = api_client.get(f"/nassav/api/collections/{collection_id}").json()["data"][
        "items"
    ]
    assert detail[0]["resource"]["avid"] == "MIX-001"
    assert detail[1]["resource"]["media_kind"] == "x"
    assert detail[1]["resource"]["x_video_id"] == video.id
    assert detail[1]["clip_start"] == 10

    membership = api_client.get(
        "/nassav/api/resource/collection-membership",
        {"avid": f"X:{video.id}"},
    )
    assert membership.status_code == 200
    body = membership.json()["data"]
    assert body["avid"] == f"x:{video.id}"
    assert body["collection_ids"] == []
    assert body["clips"][0]["collection_id"] == collection_id

    missing = api_client.post(
        f"/nassav/api/collections/{collection_id}/items",
        {"avid": "x:999999"},
        format="json",
    )
    assert missing.status_code == 400

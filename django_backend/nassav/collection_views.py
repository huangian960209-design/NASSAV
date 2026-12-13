"""HTTP views for user-defined resource collections."""

from .api_utils import build_response
from .resource_collections import (
    ResourceCollectionConflictError,
    ResourceCollectionError,
    ResourceCollectionNotFoundError,
    add_collection_item,
    create_collection,
    delete_collection,
    get_collection_detail,
    list_collections,
    membership_for_avid,
    remove_collection_item,
    reorder_collection_items,
    update_collection,
)
from .views import SchemaAPIView


class CollectionsView(SchemaAPIView):
    """GET/POST /api/collections"""

    def get(self, request):
        _ = request
        return build_response(200, "success", list_collections())

    def post(self, request):
        payload = request.data if isinstance(request.data, dict) else {}
        name = payload.get("name", "")
        description = payload.get("description", "")
        try:
            data = create_collection(name=name, description=description)
            return build_response(201, "success", data)
        except ResourceCollectionConflictError as exc:
            return build_response(409, str(exc), None)
        except ResourceCollectionError as exc:
            return build_response(400, str(exc), None)


class CollectionDetailView(SchemaAPIView):
    """GET/PATCH/DELETE /api/collections/{collection_id}"""

    def get(self, request, collection_id):
        _ = request
        try:
            return build_response(200, "success", get_collection_detail(collection_id))
        except ResourceCollectionNotFoundError as exc:
            return build_response(404, str(exc), None)

    def patch(self, request, collection_id):
        payload = request.data if isinstance(request.data, dict) else {}
        try:
            data = update_collection(
                collection_id,
                name=payload.get("name") if "name" in payload else None,
                description=payload.get("description")
                if "description" in payload
                else None,
                sort_order=payload.get("sort_order")
                if "sort_order" in payload
                else None,
            )
            return build_response(200, "success", data)
        except ResourceCollectionNotFoundError as exc:
            return build_response(404, str(exc), None)
        except ResourceCollectionConflictError as exc:
            return build_response(409, str(exc), None)
        except ResourceCollectionError as exc:
            return build_response(400, str(exc), None)

    def delete(self, request, collection_id):
        _ = request
        try:
            delete_collection(collection_id)
            return build_response(200, "success", None)
        except ResourceCollectionNotFoundError as exc:
            return build_response(404, str(exc), None)


class CollectionItemsView(SchemaAPIView):
    """POST/DELETE /api/collections/{collection_id}/items"""

    def post(self, request, collection_id):
        payload = request.data if isinstance(request.data, dict) else {}
        avid = payload.get("avid", "")
        try:
            data = add_collection_item(
                collection_id,
                avid,
                clip_start=payload.get("clip_start")
                if "clip_start" in payload
                else None,
                clip_end=payload.get("clip_end") if "clip_end" in payload else None,
            )
            code = 201 if data.get("added") else 200
            return build_response(code, "success", data)
        except ResourceCollectionNotFoundError as exc:
            return build_response(404, str(exc), None)
        except ResourceCollectionError as exc:
            return build_response(400, str(exc), None)

    def delete(self, request, collection_id):
        payload = request.data if isinstance(request.data, dict) else {}
        avid = request.query_params.get("avid", "").strip()
        if not avid:
            avid = str(payload.get("avid", "")).strip()
        has_clip = "clip_start" in payload or "clip_end" in payload
        try:
            removed = remove_collection_item(
                collection_id,
                avid,
                clip_start=payload.get("clip_start") if has_clip else None,
                clip_end=payload.get("clip_end") if has_clip else None,
            )
            if not removed:
                return build_response(404, "項目不在清單中", None)
            return build_response(
                200, "success", {"removed": True, "avid": avid.upper()}
            )
        except ResourceCollectionNotFoundError as exc:
            return build_response(404, str(exc), None)
        except ResourceCollectionError as exc:
            return build_response(400, str(exc), None)


class CollectionItemsReorderView(SchemaAPIView):
    """PUT /api/collections/{collection_id}/items/reorder"""

    def put(self, request, collection_id):
        payload = request.data if isinstance(request.data, dict) else {}
        avids = payload.get("avids") or payload.get("items") or []
        if not isinstance(avids, list):
            return build_response(400, "avids 必須為陣列", None)
        try:
            data = reorder_collection_items(collection_id, avids)
            return build_response(200, "success", data)
        except ResourceCollectionNotFoundError as exc:
            return build_response(404, str(exc), None)
        except ResourceCollectionError as exc:
            return build_response(400, str(exc), None)


class ResourceCollectionMembershipView(SchemaAPIView):
    """GET /api/resource/collection-membership?avid="""

    def get(self, request):
        avid = request.query_params.get("avid", "").strip()
        try:
            return build_response(200, "success", membership_for_avid(avid))
        except ResourceCollectionError as exc:
            return build_response(400, str(exc), None)

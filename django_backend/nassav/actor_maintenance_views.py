"""HTTP adapters for existing actor profile, avatar and library helpers."""

from typing import Any, cast

from django.shortcuts import get_object_or_404

from nassav.actor_avatar import (
    ActorAvatarUploadError,
    clear_user_avatar,
    effective_avatar_filename,
    effective_avatar_url,
    save_user_avatar,
)
from nassav.actor_filters import actor_filter_facets
from nassav.actor_name_match import match_actors
from nassav.actor_profile import (
    ActorProfileError,
    actor_profile_dict,
    update_actor_profile,
)
from nassav.api_utils import build_response
from nassav.models import Actor
from nassav.views import ActorAvatarView, SchemaAPIView


class ActorProfileView(SchemaAPIView):
    def put(self, request, actor_id):
        actor = get_object_or_404(cast(Any, Actor).objects.all(), pk=actor_id)
        try:
            data = update_actor_profile(actor, request.data)
        except ActorProfileError as exc:
            return build_response(400, str(exc), None)
        return build_response(200, "success", data)

    def get(self, request, actor_id):
        actor = get_object_or_404(cast(Any, Actor).objects.all(), pk=actor_id)
        return build_response(200, "success", actor_profile_dict(actor))


class ActorLibraryFacetsView(SchemaAPIView):
    def get(self, request):
        return build_response(200, "success", actor_filter_facets())


class ActorMatchView(SchemaAPIView):
    def get(self, request):
        name = str(request.query_params.get("name", "")).strip()
        actors = match_actors([name]) if name else []
        return build_response(
            200, "success", [{"id": actor.pk, "name": actor.name} for actor in actors]
        )


class ActorAvatarMaintenanceView(ActorAvatarView):
    def post(self, request, actor_id):
        actor = get_object_or_404(cast(Any, Actor).objects.all(), pk=actor_id)
        try:
            save_user_avatar(actor, request.FILES.get("file"))
        except ActorAvatarUploadError as exc:
            return build_response(400, str(exc), None)
        return build_response(
            200,
            "success",
            {
                "avatar_filename": effective_avatar_filename(actor),
                "avatar_url": effective_avatar_url(actor),
            },
        )

    def delete(self, request, actor_id):
        actor = get_object_or_404(cast(Any, Actor).objects.all(), pk=actor_id)
        removed = clear_user_avatar(actor)
        return build_response(200, "success", {"removed": removed})

"""Resource groups linked by the desktop detail editor."""

from django.core.paginator import Paginator
from django.db.models import Count
from rest_framework import serializers
from rest_framework.views import APIView

from nassav.api_utils import build_response
from nassav.models import Publisher
from nassav.series_groups import list_series_groups
from nassav.services import resource_queryset
import unicodedata


def publisher_key(name):
    return "".join(unicodedata.normalize("NFKC", name).split()).casefold()


def positive(value, default):
    try:
        return max(1, int(value))
    except (ValueError, TypeError):
        return default


class PublishersListView(APIView):
    serializer_class = serializers.Serializer

    def get(self, request):
        params = request.query_params
        qs = Publisher.objects.annotate(resource_count=Count("resources")).filter(
            resource_count__gt=0
        )
        if params.get("search"):
            key = publisher_key(params["search"])
            exact_ids = [
                pk
                for pk, name in qs.values_list("pk", "name")
                if publisher_key(name) == key
            ]
            qs = (
                qs.filter(pk__in=exact_ids)
                if exact_ids
                else qs.filter(name__icontains=params["search"])
            )
        if params.get("id"):
            qs = qs.filter(pk=positive(params["id"], 0))
        field = "name" if params.get("order_by") == "name" else "resource_count"
        qs = qs.order_by(("" if params.get("order") == "asc" else "-") + field, "pk")
        paginator = Paginator(qs, min(positive(params.get("page_size"), 20), 200))
        page = paginator.get_page(positive(params.get("page"), 1))
        return build_response(
            200,
            "success",
            [
                {
                    "id": item.pk,
                    "name": item.name,
                    "resource_count": getattr(item, "resource_count", 0),
                }
                for item in page.object_list
            ],
            pagination={
                "total": paginator.count,
                "page": page.number,
                "page_size": paginator.per_page,
                "pages": paginator.num_pages,
            },
        )


class SeriesListView(APIView):
    serializer_class = serializers.Serializer

    def get(self, request):
        params = request.query_params
        data, pagination = list_series_groups(
            page=positive(params.get("page"), 1),
            page_size=min(positive(params.get("page_size"), 20), 200),
            search=params.get("search", ""),
            order_by=params.get("order_by", "count"),
            order=params.get("order", "desc"),
            series_id=positive(params["id"], 0) if params.get("id") else None,
        )
        return build_response(200, "success", data, pagination=pagination)


class ResourceRegionsView(APIView):
    serializer_class = serializers.Serializer

    def get(self, request):
        params = request.query_params.copy()
        params.pop("region", None)
        rows = (
            resource_queryset(params)
            .exclude(region="")
            .order_by("region")
            .values_list("region", flat=True)
            .distinct()
        )
        return build_response(200, "success", {"regions": list(rows)})


class ResourceRelatedView(APIView):
    serializer_class = serializers.Serializer

    def get(self, request, avid):
        from nassav.recommendation.related_recommendations import (
            build_related_works,
            RelatedResourceNotFoundError,
        )

        try:
            data = build_related_works(
                avid, per_section_limit=positive(request.query_params.get("limit"), 12)
            )
        except RelatedResourceNotFoundError as exc:
            return build_response(404, str(exc), None)
        return build_response(200, "success", data)

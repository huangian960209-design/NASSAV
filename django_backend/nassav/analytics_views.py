"""Authenticated local insights endpoints using the existing API boundary."""

from django.db import transaction
from django.http import JsonResponse

from . import analytics_service as service
from .analytics_models import AnalyticsSettings
from .api_utils import build_response
from .views import SchemaAPIView


class AnalyticsSettingsView(SchemaAPIView):
    def get(self, request):
        config, _ = AnalyticsSettings.objects.get_or_create(pk=1)
        return build_response(200, "success", self.data(config))

    @staticmethod
    def data(config):
        return {
            "enabled": config.enabled,
            "generation": config.generation,
            "raw_retention_days": config.raw_retention_days,
            "weights": config.weights or service.DEFAULT_WEIGHTS,
            "provider": "rules",
        }

    @transaction.atomic
    def patch(self, request):
        AnalyticsSettings.objects.get_or_create(pk=1)
        config = AnalyticsSettings.objects.select_for_update().get(pk=1)
        payload = request.data
        if not isinstance(payload, dict):
            return build_response(400, "設定格式不正確")
        try:
            if "enabled" in payload:
                if not isinstance(payload["enabled"], bool):
                    raise ValueError("enabled 必須為布林值")
                if config.enabled != payload["enabled"]:
                    config.generation += 1
                config.enabled = payload["enabled"]
            if "raw_retention_days" in payload:
                config.raw_retention_days = int(
                    service.number(payload["raw_retention_days"], 7, 3650)
                )
            if "weights" in payload:
                weights = payload["weights"]
                if not isinstance(weights, dict) or set(weights) != set(
                    service.DEFAULT_WEIGHTS
                ):
                    raise ValueError("偏好權重欄位不完整")
                config.weights = {
                    key: service.number(value, 0, 100) for key, value in weights.items()
                }
                if not sum(config.weights.values()):
                    raise ValueError("權重總和須大於零")
        except ValueError as exc:
            return build_response(400, str(exc))
        config.save()
        return build_response(200, "success", self.data(config))


class AnalyticsEventsView(SchemaAPIView):
    def post(self, request):
        if not isinstance(request.data, dict):
            return build_response(400, "事件格式不正確")
        try:
            result = service.ingest(
                request.data.get("events"), request.data.get("generation")
            )
        except ValueError as exc:
            return build_response(400, str(exc))
        return build_response(200, "success", result)


class AnalyticsOverviewView(SchemaAPIView):
    def get(self, request):
        try:
            start, end = service.period_bounds(request.query_params)
            data = service.overview(start, end)
        except ValueError as exc:
            return build_response(400, str(exc))
        return build_response(200, "success", data)


class AnalyticsRecapView(SchemaAPIView):
    def get(self, request, year):
        try:
            data = service.recap(year, persist=False)
        except ValueError as exc:
            return build_response(400, str(exc))
        return build_response(200, "success", data)

    def post(self, request, year):
        try:
            data = service.recap(year)
        except ValueError as exc:
            return build_response(400, str(exc))
        return build_response(200, "success", data)


class AnalyticsDataView(SchemaAPIView):
    def get(self, request):
        response = JsonResponse(
            service.export_data(), json_dumps_params={"ensure_ascii": False}
        )
        response["Content-Disposition"] = 'attachment; filename="nassav-insights.json"'
        response["Cache-Control"] = "no-store"
        return response

    def delete(self, request):
        service.clear_data()
        return build_response(200, "已清除統計並暫停記錄")


class AnalyticsHighlightsView(SchemaAPIView):
    def post(self, request):
        from .resource_collections import ResourceCollectionError

        if not isinstance(request.data, dict):
            return build_response(400, "日期格式不正確")
        try:
            start, end = service.period_bounds(request.data)
            data = service.create_highlights(start, end)
        except (ValueError, ResourceCollectionError) as exc:
            return build_response(400, str(exc))
        return build_response(201, "success", data)

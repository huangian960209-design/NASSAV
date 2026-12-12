"""Authenticated, whitelisted model preparation jobs and local resource status."""

import os
import shutil
from pathlib import Path

import requests

from .api_utils import build_response
from .subtitle_models import SubtitleJob
from .subtitles import service
from .subtitles.catalog import MODELS
from .subtitles.engine import UAVEngine, configuration
from .subtitles.translation import ENDPOINT
from .views import SchemaAPIView


class SubtitleModelsView(SchemaAPIView):
    def get(self, request):
        data = Path(configuration()["data"])
        tags, loaded = {}, {}
        try:
            with requests.Session() as session:
                session.trust_env = False
                response = session.get(ENDPOINT + "/api/tags", timeout=3)
                response.raise_for_status()
                tags = {
                    item["name"]: item for item in response.json().get("models", [])
                }
                response = session.get(ENDPOINT + "/api/ps", timeout=3)
                response.raise_for_status()
                loaded = {
                    item["name"]: item for item in response.json().get("models", [])
                }
        except (requests.RequestException, ValueError, KeyError):
            pass
        names = {
            "fast": "ggml-base-q5_1.bin",
            "balanced": "ggml-small-q5_1.bin",
            "quality": "ggml-large-v3-turbo-q5_0.bin",
        }
        models = []
        for key, definition in MODELS.items():
            service.recover_stale(f"model:{key}")
            alias = definition.get("alias")
            if alias:
                installed = alias in tags
            elif key == "auto":
                installed = (data / "subtitle_tools" / "asr").is_dir()
            else:
                installed = (
                    data
                    / "subtitle_tools"
                    / "models"
                    / definition.get("filename", names.get(key, ""))
                ).is_file()
            current = loaded.get(alias, {})
            models.append(
                {
                    "id": key,
                    "label": definition["label"],
                    "kind": definition["kind"],
                    "version": "ReazonSpeech K2 v2 / pack v1"
                    if key == "auto"
                    else "whisper.cpp v1.9.1 / Q5"
                    if definition["kind"] == "asr"
                    else "Hy-MT3 / Q4_K_M",
                    "installed": installed,
                    "digest": tags.get(alias, {}).get("digest"),
                    "bytes": tags.get(alias, {}).get("size", definition.get("bytes")),
                    "vram_bytes": current.get("size_vram", 0),
                    "loaded": bool(current),
                    "job": service.serialize(
                        SubtitleJob.objects.filter(pk=f"model:{key}").first()
                    ),
                }
            )
        parent = data if data.exists() else Path(configuration()["python"]).parent
        try:
            free = shutil.disk_usage(parent).free
        except OSError:
            free = None
        return build_response(
            200,
            "success",
            {"models": models, "cpu_threads": os.cpu_count(), "disk_free_bytes": free},
        )

    def post(self, request):
        payload = request.data if isinstance(request.data, dict) else {}
        key = payload.get("model")
        if not isinstance(key, str) or key not in MODELS:
            return build_response(400, "模型選項無效")
        if not UAVEngine().available():
            return build_response(503, "字幕執行環境尚未就緒")
        job = service.enqueue(f"model:{key}", "prepare", key)
        return build_response(202, "模型準備工作已加入佇列", service.serialize(job))

    def delete(self, request):
        payload = request.data if isinstance(request.data, dict) else {}
        key = payload.get("model")
        if not isinstance(key, str) or key not in MODELS:
            return build_response(400, "模型選項無效")
        service.cancel(f"model:{key}")
        return build_response(200, "已請求取消模型準備")

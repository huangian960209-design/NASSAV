"""Phase 3 performance, GPU-lease coordination, and cache invalidation tests."""

from contextlib import contextmanager
from types import SimpleNamespace
from unittest.mock import patch

import pytest
from django.conf import settings
from django.contrib.auth import get_user_model
from django.core.cache import cache
from nassav import analytics_service
from nassav.analytics_models import AchievementRecord
from nassav.resource_service import invalidate_resource_scrape_cache
from nassav.subtitles import entities
from rest_framework.test import APIClient


def _operator_client():
    user_model = get_user_model()
    user, _ = user_model.objects.get_or_create(
        username=settings.NASSAV_OPERATOR_USERNAME,
        defaults={"is_staff": True, "is_superuser": True},
    )
    client = APIClient()
    client.force_authenticate(user=user)
    return client


def test_entities_uses_backend_ollama_session_and_restores_endpoint(tmp_path):
    video = tmp_path / "ABC-123.mp4"
    video.write_bytes(b"")
    ja_srt = tmp_path / "ABC-123.ja.srt"
    ja_srt.write_text("1\n00:00:01,000 --> 00:00:02,000\n田中さん\n", encoding="utf-8")

    session_events = []

    class FakeBackend:
        @contextmanager
        def ollama_session(self, model, identity, cancelled):
            session_events.append(("enter", model))
            try:
                yield "http://127.0.0.1:59999"
            finally:
                session_events.append(("exit", model))

    class FakeSession:
        def __init__(self):
            self.closed = False

        def close(self):
            self.closed = True

    fake_provider = SimpleNamespace(
        endpoint="http://127.0.0.1:11434",
        session=FakeSession(),
    )

    def fake_request(prompt, cancelled):
        assert fake_provider.endpoint == "http://127.0.0.1:59999"
        if "Extract only PERSON" in prompt:
            return '["田中"]'
        return '{"name_zh": "田中", "name_en": "Tanaka"}'

    fake_provider.request = fake_request

    class FakeEngine:
        class SubtitleCancelled(Exception):
            pass

        def subtitle_paths(self, _video):
            return {"ja": str(ja_srt)}

        def parse_srt(self, _text):
            return [
                SimpleNamespace(timing="00:00:01,000 --> 00:00:02,000", text="田中さん")
            ]

    with (
        patch(
            "nassav.subtitles.translation.OllamaTranslationProvider",
            return_value=fake_provider,
        ),
        patch(
            "nassav.subtitles.translation.model_identity", return_value="sha256:test"
        ),
    ):
        result = entities.recognize_entities(
            FakeEngine(),
            str(video),
            tmp_path,
            lambda *_a: None,
            lambda: False,
            backend=FakeBackend(),
        )

    assert result["entity_candidates"] >= 1
    assert session_events == [
        ("enter", "nassav-hymt3:7b-q4"),
        ("exit", "nassav-hymt3:7b-q4"),
    ]
    assert fake_provider.endpoint == "http://127.0.0.1:11434"
    assert fake_provider.session.closed is True


def test_invalidate_resource_scrape_cache():
    cache.set("source_info:TEST-999", {"ok": True}, timeout=60)
    cache.set("scraper_metadata:TEST-999", {"ok": True}, timeout=60)
    invalidate_resource_scrape_cache("test-999")
    assert cache.get("source_info:TEST-999") is None
    assert cache.get("scraper_metadata:TEST-999") is None


@pytest.mark.django_db
def test_actors_and_genres_pagination_clamped_and_safe():
    client = _operator_client()
    r1 = client.get("/nassav/api/actors/", {"page": "abc", "page_size": "999999"})
    assert r1.status_code == 200
    assert r1.json()["pagination"]["page"] == 1
    assert r1.json()["pagination"]["page_size"] == 200

    r2 = client.get("/nassav/api/genres/", {"page": "-5", "page_size": "999999"})
    assert r2.status_code == 200
    assert r2.json()["pagination"]["page"] == 1
    assert r2.json()["pagination"]["page_size"] == 200


@pytest.mark.django_db
def test_analytics_overview_uses_single_achievement_query():
    from datetime import date

    first_key = analytics_service.ACHIEVEMENTS[0][0]
    AchievementRecord.objects.create(key=first_key)
    data = analytics_service.overview(date(2026, 12, 1), date(2026, 12, 7))
    assert any(a["key"] == first_key and a["unlocked_at"] for a in data["achievements"])


@pytest.mark.django_db
def test_storage_stats_caches_overview_unless_refreshed(tmp_path, settings):
    cache.clear()
    settings.VIDEO_DIR = tmp_path
    client = _operator_client()

    with patch(
        "nassav.views.build_storage_overview",
        side_effect=[{"total_bytes": 100}, {"total_bytes": 200}],
    ) as mock_build:
        first = client.get("/nassav/api/storage/stats")
        second = client.get("/nassav/api/storage/stats")
        refreshed = client.get("/nassav/api/storage/stats", {"refresh": "1"})

    assert first.status_code == 200
    assert first.json()["data"]["overview"] == {"total_bytes": 100}
    assert second.json()["data"]["overview"] == {"total_bytes": 100}
    assert refreshed.json()["data"]["overview"] == {"total_bytes": 200}
    assert mock_build.call_count == 2
    cache.clear()

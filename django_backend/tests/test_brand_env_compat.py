"""Tests for Nyxia brand metadata and NYXIA_/NASSAV_ env var compatibility."""

from __future__ import annotations

import pytest
from django.apps import apps
from django.conf import settings

from django_project.brand import BRAND_NAME, env_get
from nassav.access import OperatorSessionAuthentication


def test_env_get_prefers_nyxia_over_nassav(monkeypatch):
    monkeypatch.setenv("NYXIA_SAMPLE_KEY", "nyxia-val")
    monkeypatch.setenv("NASSAV_SAMPLE_KEY", "nassav-val")
    assert env_get("NYXIA_SAMPLE_KEY", "NASSAV_SAMPLE_KEY", "fallback") == "nyxia-val"


def test_env_get_falls_back_to_nassav_and_default(monkeypatch):
    monkeypatch.delenv("NYXIA_SAMPLE_KEY", raising=False)
    monkeypatch.setenv("NASSAV_SAMPLE_KEY", "nassav-val")
    assert env_get("NYXIA_SAMPLE_KEY", "NASSAV_SAMPLE_KEY", "fallback") == "nassav-val"

    monkeypatch.delenv("NASSAV_SAMPLE_KEY", raising=False)
    assert env_get("NYXIA_SAMPLE_KEY", "NASSAV_SAMPLE_KEY", "fallback") == "fallback"


def test_brand_metadata_and_legacy_persistence_preserved():
    assert BRAND_NAME == "Nyxia"
    assert settings.SPECTACULAR_SETTINGS["TITLE"] == "Nyxia Backend API"
    assert settings.NASSAV_OPERATOR_USERNAME == "nassav"

    app_config = apps.get_app_config("nassav")
    assert app_config.name == "nassav"
    assert app_config.verbose_name == "Nyxia Backend"
    assert (
        OperatorSessionAuthentication().authenticate_header(None)
        == 'Session realm="Nyxia"'
    )


def test_mcp_server_brand_when_installed():
    mcp = pytest.importorskip("mcp")
    assert mcp is not None
    from django_project.mcp_server import build_server

    server = build_server(reader=object())
    assert server.name == "Nyxia Library"

"""Centralized brand metadata and environment variable compatibility helpers."""

from __future__ import annotations

import os

BRAND_NAME = "Nyxia"
BRAND_UPPER = "NYXIA"
BRAND_SLUG = "nyxia"
BRAND_TAGLINE = "Your Private Media Universe"
BRAND_DESCRIPTION_ZH = "私人媒體管理平台"


def env_get(
    primary_key: str,
    legacy_key: str,
    default: str | None = None,
    *,
    allow_empty: bool = False,
) -> str | None:
    """Read primary NYXIA_* env var first, falling back to legacy NASSAV_*."""
    primary = os.getenv(primary_key)
    if primary is not None and (allow_empty or primary != ""):
        return primary
    legacy = os.getenv(legacy_key)
    if legacy is not None and (allow_empty or legacy != ""):
        return legacy
    return default

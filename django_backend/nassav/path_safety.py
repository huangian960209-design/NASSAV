"""Path validation helpers for filesystem-backed media and resource endpoints."""

import re
from pathlib import Path

AVID_PATTERN = re.compile(r"^[A-Za-z0-9_-]{1,64}$")


def normalize_safe_avid(raw: str | None) -> str | None:
    """Return normalized uppercase AVID if safe, otherwise None."""
    if not isinstance(raw, str):
        return None
    avid = raw.strip().upper()
    if not avid or not AVID_PATTERN.fullmatch(avid):
        return None
    return avid


def safe_filename_part(name: str | None) -> str | None:
    """Return stripped filename component if it contains no path separators or traversal."""
    if not isinstance(name, str):
        return None
    cleaned = name.strip()
    if (
        not cleaned
        or cleaned in {".", ".."}
        or "/" in cleaned
        or "\\" in cleaned
        or "\x00" in cleaned
    ):
        return None
    return cleaned


def resolve_within_root(root: Path, *parts: str) -> Path:
    """Resolve ``root.joinpath(*parts)`` and ensure it stays inside ``root``."""
    root_resolved = Path(root).resolve()
    target = root_resolved.joinpath(*parts).resolve()
    if not target.is_relative_to(root_resolved):
        raise ValueError("Path escapes root directory")
    return target

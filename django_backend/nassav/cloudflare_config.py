"""Optional browser credentials for MissAV and related Cloudflare-protected pages."""

from __future__ import annotations

from pathlib import Path


def browser_headers(settings: dict, config_dir: Path) -> dict[str, str]:
    """Read an optional two-line cookie/UA file, then apply explicit overrides."""
    cookie = ""
    user_agent = ""
    cookie_file = settings.get("CookieFile") or settings.get("cookie_file") or ""
    if cookie_file:
        path = Path(cookie_file)
        if not path.is_absolute():
            path = config_dir / path
        try:
            lines = path.read_text(encoding="utf-8").splitlines()
        except OSError as exc:
            raise ValueError(f"Cannot read Cloudflare CookieFile: {path}") from exc
        if len(lines) != 2:
            raise ValueError(
                "Cloudflare CookieFile must contain a cookie and a user agent on separate lines"
            )
        cookie, user_agent = (line.strip() for line in lines)

    cookie = (settings.get("Cookie") or settings.get("cookie") or "").strip() or cookie
    user_agent = (
        settings.get("UserAgent") or settings.get("user_agent") or ""
    ).strip() or user_agent
    headers: dict[str, str] = {}
    if cookie:
        headers["Cookie"] = cookie
    if user_agent:
        headers["User-Agent"] = user_agent
    return headers


def missav_impersonate(settings: dict, default: str) -> str:
    value = settings.get("Impersonate") or settings.get("impersonate")
    if isinstance(value, str) and value.strip():
        return value.strip()
    return default

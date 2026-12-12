from pathlib import Path

import pytest

from nassav.cloudflare_config import browser_headers, missav_impersonate


def test_browser_headers_from_file(tmp_path: Path):
    cookie_file = tmp_path / "missav-cookie.txt"
    cookie_file.write_text(
        "cf_clearance=abc\nMozilla/5.0 TestAgent\n",
        encoding="utf-8",
    )
    headers = browser_headers({"CookieFile": cookie_file.name}, tmp_path)
    assert headers["Cookie"] == "cf_clearance=abc"
    assert headers["User-Agent"] == "Mozilla/5.0 TestAgent"


def test_browser_headers_explicit_override(tmp_path: Path):
    cookie_file = tmp_path / "missav-cookie.txt"
    cookie_file.write_text("from=file\nUA-file\n", encoding="utf-8")
    headers = browser_headers(
        {
            "CookieFile": cookie_file.name,
            "Cookie": "from=config",
            "UserAgent": "UA-config",
        },
        tmp_path,
    )
    assert headers["Cookie"] == "from=config"
    assert headers["User-Agent"] == "UA-config"


def test_missav_impersonate_default():
    assert missav_impersonate({}, "chrome110") == "chrome110"
    assert missav_impersonate({"Impersonate": "chrome120"}, "chrome110") == "chrome120"


def test_cookie_file_must_have_two_lines(tmp_path: Path):
    bad = tmp_path / "bad.txt"
    bad.write_text("only-one-line\n", encoding="utf-8")
    with pytest.raises(ValueError, match="separate lines"):
        browser_headers({"CookieFile": bad.name}, tmp_path)

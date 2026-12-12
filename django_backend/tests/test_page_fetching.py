"""Offline fallback and content validation tests."""

import pytest

from nassav.page_fetching.contracts import BrowserPageClient, FetchFailure, PageResult
from nassav.page_fetching.service import PageFetchService


class FakeBrowser(BrowserPageClient):
    def __init__(self, result):
        self.result = result
        self.calls = 0

    def fetch(self, url, *, timeout_ms):
        self.calls += 1
        return self.result


def test_browser_first_valid_page_skips_direct():
    browser = FakeBrowser(
        PageResult(
            html="<video>yes</video>",
            final_url="https://site.test/a",
            provider="byparr",
        )
    )
    service = PageFetchService(browser)
    result = service.fetch(
        "https://site.test/a",
        direct_fetch=lambda: 1 / 0,
        validator=lambda html: "<video>" in html,
        strategy="browser_first",
    )
    assert result.ok and browser.calls == 1


def test_direct_first_valid_page_skips_browser():
    browser = FakeBrowser(PageResult(failure=FetchFailure.CONNECTION))
    result = PageFetchService(browser).fetch(
        "https://site.test/a",
        direct_fetch=lambda: "valid",
        validator=lambda html: html == "valid",
        strategy="direct_first",
    )
    assert result.ok and browser.calls == 0


@pytest.mark.parametrize("strategy", ["browser_first", "direct_only"])
def test_normal_page_with_cloudflare_js_detections_is_accepted(strategy):
    html = """
    <html><head><title>TEST-001</title></head><body><video>yes</video>
    <script>var u='/cdn-cgi/challenge-platform/scripts/jsd/main.js?ray=test';
    var a=document.createElement('script');a.src=u;</script></body></html>
    """
    browser = FakeBrowser(
        PageResult(html=html, final_url="https://site.test/a", provider="byparr")
    )
    calls = []
    result = PageFetchService(browser).fetch(
        "https://site.test/a",
        direct_fetch=lambda: calls.append(1) or html,
        validator=lambda value: "<video>yes</video>" in value,
        strategy=strategy,
    )
    assert result.ok
    assert result.html == html
    assert calls == ([] if strategy == "browser_first" else [1])


@pytest.mark.parametrize(
    "challenge",
    [
        "<title>Just a moment...</title>",
        '<form id="cf-challenge">Verify</form>',
        '<script src="/cdn-cgi/challenge-platform/h/g/orchestrate/chl_page/v1"></script>',
        "Checking your browser",
    ],
)
def test_real_challenge_with_background_detection_still_rejected(challenge):
    html = challenge + (
        '<script src="/cdn-cgi/challenge-platform/scripts/jsd/main.js"></script>'
    )
    result = PageFetchService(None).fetch(
        "https://site.test/a",
        direct_fetch=lambda: html,
        validator=lambda _html: True,
        strategy="direct_only",
    )
    assert result.failure == FetchFailure.CHALLENGE


def test_background_detection_does_not_bypass_source_validation():
    result = PageFetchService(None).fetch(
        "https://site.test/a",
        direct_fetch=lambda: (
            '<script src="/cdn-cgi/challenge-platform/scripts/jsd/main.js"></script>'
        ),
        validator=lambda _html: False,
        strategy="direct_only",
    )
    assert result.failure == FetchFailure.PAGE_MISMATCH


def test_challenge_and_mismatch_fall_back_once():
    browser = FakeBrowser(
        PageResult(
            html="Just a moment...", final_url="https://site.test/a", provider="byparr"
        )
    )
    calls = []
    result = PageFetchService(browser).fetch(
        "https://site.test/a",
        direct_fetch=lambda: calls.append(1) or "business",
        validator=lambda html: html == "business",
        strategy="browser_first",
    )
    assert result.ok and calls == [1] and browser.calls == 1
    browser.result = PageResult(
        html="business", final_url="https://other.test/a", provider="byparr"
    )
    assert (
        PageFetchService(browser)
        .fetch(
            "https://site.test/a",
            direct_fetch=lambda: None,
            validator=lambda _html: True,
            strategy="browser_first",
        )
        .failure
        == FetchFailure.EMPTY
    )


def test_connection_failure_skips_browser_for_remaining_candidates():
    browser = FakeBrowser(
        PageResult(failure=FetchFailure.CONNECTION, provider="byparr")
    )
    service = PageFetchService(browser)
    for path in ("a", "b"):
        service.fetch(
            f"https://site.test/{path}",
            direct_fetch=lambda: None,
            validator=lambda _html: True,
            strategy="browser_first",
        )
    assert browser.calls == 1
    service.reset_lookup()
    service.fetch(
        "https://site.test/c",
        direct_fetch=lambda: None,
        validator=lambda _html: True,
        strategy="browser_first",
    )
    assert browser.calls == 2


def test_direct_redirect_to_other_host_is_rejected():
    service = PageFetchService(None)
    result = service.fetch(
        "https://site.test/a",
        direct_fetch=lambda: PageResult(
            html="business", final_url="https://other.test/a", provider="direct"
        ),
        validator=lambda _html: True,
        strategy="direct_only",
    )
    assert result.failure == FetchFailure.PAGE_MISMATCH


def test_browser_connection_failure_is_scoped_to_one_lookup():
    browser = FakeBrowser(
        PageResult(failure=FetchFailure.CONNECTION, provider="byparr")
    )
    shared = PageFetchService(browser)
    first = shared.for_lookup()
    second = shared.for_lookup()
    first.fetch(
        "https://site.test/a",
        direct_fetch=lambda: None,
        validator=lambda _html: True,
        strategy="browser_first",
    )
    second.fetch(
        "https://site.test/b",
        direct_fetch=lambda: None,
        validator=lambda _html: True,
        strategy="browser_first",
    )
    assert browser.calls == 2

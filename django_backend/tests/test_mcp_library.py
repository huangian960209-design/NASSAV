"""Offline MCP transport/security and isolated library projection tests.

Run: uv run --extra mcp pytest tests/test_mcp_library.py -v
"""

import asyncio
import json
from datetime import timedelta

import pytest
from django.utils import timezone

pytest.importorskip(
    "mcp", reason="Install the optional mcp extra to test the connector"
)

from django_project.mcp_server import create_app
from nassav.mcp_service import DjangoLibraryReader
from starlette.testclient import TestClient

TOKEN = "test-only-mcp-token-32-characters-long"
HEADERS = {
    "Authorization": f"Bearer {TOKEN}",
    "Accept": "application/json, text/event-stream",
    "MCP-Protocol-Version": "2025-11-25",
}
TOOLS = {
    "search_videos",
    "get_video_details",
    "get_watch_history",
    "get_watch_statistics",
    "get_user_preferences",
    "get_library_status",
}


@pytest.fixture
def mcp_http(monkeypatch):
    monkeypatch.setenv("NASSAV_MCP_TOKEN", TOKEN)
    monkeypatch.delenv("NASSAV_MCP_PUBLIC_URL", raising=False)
    with TestClient(
        create_app(), base_url="http://localhost:9791", headers=HEADERS
    ) as http:
        yield http


def rpc(http, method, params=None):
    response = http.post(
        "/mcp",
        json={"jsonrpc": "2.0", "id": 1, "method": method, "params": params or {}},
    )
    assert response.status_code == 200, response.text
    return response.json()


@pytest.mark.parametrize(
    "token", [None, "", "short", "a" * 31, "a" * 32 + " ", "密" * 32]
)
def test_startup_requires_dedicated_strong_token(monkeypatch, token):
    if token is None:
        monkeypatch.delenv("NASSAV_MCP_TOKEN", raising=False)
    else:
        monkeypatch.setenv("NASSAV_MCP_TOKEN", token)
    with pytest.raises(RuntimeError, match="NASSAV_MCP_TOKEN"):
        create_app()


@pytest.mark.parametrize(
    "url",
    [
        "http://example.com/mcp",
        "https://example.com/",
        "https://user:pass@example.com/mcp",
        "https://example.com/mcp?token=x",
        "https://*.example.com/mcp",
    ],
)
def test_public_url_validation(monkeypatch, url):
    monkeypatch.setenv("NASSAV_MCP_TOKEN", TOKEN)
    monkeypatch.setenv("NASSAV_MCP_PUBLIC_URL", url)
    with pytest.raises(RuntimeError, match="NASSAV_MCP_PUBLIC_URL"):
        create_app()


@pytest.mark.parametrize(
    "authorization", ["", "Basic ignored", "Bearer wrong", f"Bearer {TOKEN} extra"]
)
def test_missing_invalid_token_rejected_before_parsing(mcp_http, authorization):
    response = mcp_http.post(
        "/mcp", content="invalid json", headers={"Authorization": authorization}
    )
    assert response.status_code == 401
    assert response.headers["Cache-Control"] == "no-store"
    assert response.headers["WWW-Authenticate"].startswith("Bearer ")
    assert TOKEN not in response.text
    # A browser session is not accepted in lieu of the dedicated token.
    response = mcp_http.get(
        "/mcp", headers={"Authorization": "", "Cookie": "sessionid=anything"}
    )
    assert response.status_code == 401


@pytest.mark.parametrize(
    "headers,status",
    [({"Host": "evil.example"}, 421), ({"Origin": "https://evil.example"}, 403)],
)
def test_host_origin_validation(mcp_http, headers, status):
    response = mcp_http.post(
        "/mcp",
        json={"jsonrpc": "2.0", "id": 1, "method": "tools/list"},
        headers=headers,
    )
    assert response.status_code == status


def test_initialize_and_tool_discovery(mcp_http):
    initialized = rpc(
        mcp_http,
        "initialize",
        {
            "protocolVersion": "2025-11-25",
            "capabilities": {},
            "clientInfo": {"name": "test", "version": "1"},
        },
    )
    assert initialized["result"]["serverInfo"]["name"] == "NASSAV Library"
    tools = rpc(mcp_http, "tools/list")["result"]["tools"]
    assert {tool["name"] for tool in tools} == TOOLS
    for tool in tools:
        assert tool["annotations"]["readOnlyHint"] is True
        assert tool["annotations"]["destructiveHint"] is False
    search = next(tool for tool in tools if tool["name"] == "search_videos")
    assert search["inputSchema"]["properties"]["limit"]["maximum"] == 50


def test_public_hostname_allowed_only_when_configured(monkeypatch):
    monkeypatch.setenv("NASSAV_MCP_TOKEN", TOKEN)
    monkeypatch.setenv("NASSAV_MCP_PUBLIC_URL", "https://library.example.com/mcp")
    with TestClient(
        create_app(), base_url="https://library.example.com", headers=HEADERS
    ) as http:
        assert "result" in rpc(http, "tools/list")
        assert http.get("/nassav/api/resources").status_code == 404
        assert http.get("/resource/video/private.mp4").status_code == 404


def test_request_size_limit(mcp_http):
    response = mcp_http.post(
        "/mcp", content="x" * 17000, headers={"Content-Type": "application/json"}
    )
    assert response.status_code == 413


@pytest.mark.django_db(transaction=True)
def test_tools_read_real_library_without_leaking_raw_fields(
    mcp_http, resource_factory, actor_factory, genre_factory
):
    actor = actor_factory(name="Library actor")
    genre = genre_factory(name="Library genre")
    resource = resource_factory(
        avid="MCP-001",
        is_favorite=True,
        watch_count=3,
        last_watched_at=timezone.now(),
        file_exists=True,
        file_size=100,
        metadata={"cookie": "secret-cookie", "path": "C:/private/file"},
        m3u8="https://secret-stream",
        user_note="private note",
    )
    resource.actors.add(actor)
    resource.genres.add(genre)
    arguments = {
        "search_videos": {"query": "Library actor"},
        "get_video_details": {"avid": "MCP-001"},
        "get_watch_history": {},
        "get_watch_statistics": {},
        "get_user_preferences": {},
        "get_library_status": {},
    }
    for name, args in arguments.items():
        result = rpc(mcp_http, "tools/call", {"name": name, "arguments": args})[
            "result"
        ]
        assert result.get("isError") is not True, result
        assert result["structuredContent"]
        text = json.dumps(result)
        for secret in [
            "secret-cookie",
            "C:/private/file",
            "https://secret-stream",
            "private note",
        ]:
            assert secret not in text
    resource.refresh_from_db()
    assert resource.watch_count == 3
    assert resource.is_favorite is True


@pytest.mark.parametrize(
    "name,args",
    [
        ("search_videos", {"limit": 51}),
        ("search_videos", {"offset": -1}),
        ("search_videos", {"query": "x" * 201}),
        ("get_watch_history", {"since": "2026-02-31T00:00:00Z"}),
        ("get_watch_history", {"since": "2026-01-01T00:00:00"}),
        ("get_video_details", {"avid": ""}),
    ],
)
def test_invalid_arguments_are_tool_errors(mcp_http, name, args):
    result = rpc(mcp_http, "tools/call", {"name": name, "arguments": args})["result"]
    assert result["isError"] is True


@pytest.mark.django_db
def test_search_pagination_history_and_favorite_basis(resource_factory, actor_factory):
    now = timezone.now()
    first = resource_factory(
        avid="MCP-001", is_favorite=True, watch_count=4, last_watched_at=now
    )
    resource_factory(
        avid="MCP-002",
        is_favorite=False,
        watch_count=10,
        last_watched_at=now - timedelta(days=7),
    )
    resource_factory(avid="MCP-003")
    first.actors.add(actor_factory(name="Favorite actor"))
    reader = DjangoLibraryReader()
    page = reader.search("MCP", limit=1)
    assert page["items"][0]["avid"] == "MCP-001"
    assert page["next_offset"] == 1
    assert reader.search("MCP", offset=2)["next_offset"] is None
    assert len(reader.search("", favorite=True)["items"]) == 1
    assert [
        row["avid"] for row in reader.history(now - timedelta(days=1))["items"]
    ] == ["MCP-001"]
    assert reader.statistics()["lifetime_play_starts"] == 14
    assert reader.statistics()["actual_watch_seconds"] is None
    assert reader.preferences()["actors"][0]["favorite_videos"] == 1
    with pytest.raises(ValueError, match="not found"):
        reader.details("MISSING")


@pytest.mark.django_db
def test_empty_library_counters():
    reader = DjangoLibraryReader()
    assert reader.statistics()["lifetime_play_starts"] == 0
    assert reader.preferences()["actors"] == []
    assert reader.history()["items"] == []


@pytest.mark.django_db
def test_pagination_cap_does_not_return_unusable_cursor():
    from nassav.models import AVResource

    AVResource.objects.bulk_create(
        AVResource(avid=f"BOUND-{index:05}") for index in range(10002)
    )
    page = DjangoLibraryReader().search("BOUND", limit=1, offset=10000)
    assert page["items"][0]["avid"] == "BOUND-10000"
    assert page["next_offset"] is None
    assert page["pagination_limit_reached"] is True


@pytest.mark.django_db(transaction=True)
@pytest.mark.parametrize("mode", ["auto", "legacy"])
def test_official_sdk_client_over_http(monkeypatch, resource_factory, mode):
    import httpx2
    from mcp import Client
    from mcp.client.streamable_http import streamable_http_client

    resource_factory(avid="SDK-001")
    monkeypatch.setenv("NASSAV_MCP_TOKEN", TOKEN)
    monkeypatch.delenv("NASSAV_MCP_PUBLIC_URL", raising=False)
    app = create_app()

    async def connect():
        async with (
            app.router.lifespan_context(app),
            httpx2.AsyncClient(
                transport=httpx2.ASGITransport(app=app),
                headers={"Authorization": f"Bearer {TOKEN}"},
            ) as http,
        ):
            transport = streamable_http_client(
                "http://localhost:9791/mcp", http_client=http
            )
            async with Client(transport, mode=mode, cache=None) as client:
                tools = await client.list_tools()
                assert {tool.name for tool in tools.tools} == TOOLS
                result = await client.call_tool(
                    "get_video_details", {"avid": "SDK-001"}
                )
                assert not result.is_error
                assert result.structured_content["avid"] == "SDK-001"

    asyncio.run(connect())

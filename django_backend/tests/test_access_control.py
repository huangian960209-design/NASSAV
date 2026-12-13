"""P1 session, CSRF, and task-stream access regressions.

Run with DB_ENGINE=sqlite and the template config; test credentials and files are disposable.
"""

import asyncio

import pytest
from channels.layers import get_channel_layer
from channels.testing import WebsocketCommunicator
from django.conf import settings
from django.contrib.auth import get_user_model
from django.test import Client
from rest_framework.test import APIClient

from django_project.asgi import application
from nassav import scrape_jobs, tasks
from nassav.models import AVResource


@pytest.mark.django_db
def test_anonymous_sensitive_routes_are_denied(resource_factory, settings, tmp_path):
    client = APIClient()
    avid = "P1-DENY-1"
    resource_factory(avid=avid)
    settings.COVER_DIR = tmp_path / "cover"
    settings.COVER_DIR.mkdir()
    cover = settings.COVER_DIR / f"{avid}.jpg"
    cover.write_bytes(b"test-cover")
    task_id = "00000000-0000-0000-0000-000000000001"
    cases = [
        client.get("/nassav/api/source/cookie"),
        client.put("/nassav/api/setting", {"color_mode": "light"}, format="json"),
        client.delete(f"/nassav/api/resource/{avid}"),
        client.post("/nassav/api/recommendations/reset", {}, format="json"),
        client.get("/nassav/api/tasks/queue/status"),
        client.get(
            f"/nassav/api/resource/jobs/{task_id}",
            HTTP_X_RESOURCE_JOB_TOKEN=scrape_jobs.job_token(task_id),
        ),
    ]
    assert [response.status_code for response in cases] == [401] * len(cases)
    assert AVResource.objects.filter(avid=avid).exists()
    assert cover.exists()


@pytest.mark.django_db
def test_only_configured_operator_can_use_business_api(operator_user, settings):
    client = APIClient()
    other = get_user_model().objects.create_user("other", password="test-only-password")
    client.force_login(other)
    assert client.get("/nassav/api/source/cookie").status_code == 403
    client.force_login(operator_user)
    assert client.get("/nassav/api/source/cookie").status_code == 200


@pytest.mark.django_db
def test_session_login_requires_csrf_and_protects_writes(operator_user):
    browser = Client(enforce_csrf_checks=True)
    session = browser.get("/nassav/api/auth/session")
    assert session.status_code == 200
    assert session.json()["data"]["authenticated"] is False
    assert settings.CSRF_COOKIE_NAME in browser.cookies
    credentials = {
        "username": operator_user.get_username(),
        "password": "p0-p1-test-only-password",
    }
    assert (
        browser.post(
            "/nassav/api/auth/login", credentials, content_type="application/json"
        ).status_code
        == 403
    )
    token = browser.cookies[settings.CSRF_COOKIE_NAME].value
    response = browser.post(
        "/nassav/api/auth/login",
        credentials,
        content_type="application/json",
        HTTP_X_CSRFTOKEN=token,
    )
    assert response.status_code == 200
    assert (
        browser.get("/nassav/api/auth/session").json()["data"]["authenticated"] is True
    )
    assert (
        browser.put(
            "/nassav/api/setting",
            {"color_mode": "light"},
            content_type="application/json",
        ).status_code
        == 403
    )
    token = browser.cookies[settings.CSRF_COOKIE_NAME].value
    assert (
        browser.put(
            "/nassav/api/setting",
            {"color_mode": "light"},
            content_type="application/json",
            HTTP_X_CSRFTOKEN=token,
        ).status_code
        == 200
    )
    assert browser.post("/nassav/api/auth/logout").status_code == 403
    assert (
        browser.post("/nassav/api/auth/logout", HTTP_X_CSRFTOKEN=token).status_code
        == 200
    )
    assert browser.get("/nassav/api/source/cookie").status_code == 401


@pytest.mark.django_db
def test_signed_job_snapshot_still_requires_session_and_token(api_client, monkeypatch):
    task_id = "00000000-0000-0000-0000-000000000002"
    monkeypatch.setattr(
        scrape_jobs,
        "get_resource_job",
        lambda task_id: {"task_id": task_id, "state": "running", "stage": "saving"},
    )
    path = f"/nassav/api/resource/jobs/{task_id}"
    assert api_client.get(path).status_code == 403
    assert (
        api_client.get(
            path, HTTP_X_RESOURCE_JOB_TOKEN=scrape_jobs.job_token(task_id)
        ).status_code
        == 200
    )


@pytest.mark.django_db(transaction=True)
def test_task_websocket_rejects_anonymous_and_cross_origin(monkeypatch, ws_headers):
    monkeypatch.setattr(tasks, "get_task_queue_status", lambda: {"active_tasks": []})

    async def run():
        denied_headers = [
            [(b"host", b"localhost"), (b"origin", b"http://localhost")],
            [
                (key, b"https://evil.example" if key == b"origin" else value)
                for key, value in ws_headers
            ],
            [(key, value) for key, value in ws_headers if key != b"origin"],
        ]
        for headers in denied_headers:
            communicator = WebsocketCommunicator(
                application, "/nassav/ws/tasks/", headers=headers
            )
            connected, _ = await communicator.connect()
            assert not connected
            await communicator.wait()
        communicator = WebsocketCommunicator(
            application, "/nassav/ws/tasks/", headers=ws_headers
        )
        connected, _ = await communicator.connect()
        assert connected
        assert (await communicator.receive_json_from())["type"] == "queue_status"
        await communicator.disconnect()

        proxy_headers = [
            (b"host", b"localhost:8443"),
            (b"origin", b"https://localhost:8443"),
            (b"x-forwarded-proto", b"https"),
            next((header for header in ws_headers if header[0] == b"cookie")),
        ]
        proxied = WebsocketCommunicator(
            application, "/nassav/ws/tasks/", headers=proxy_headers
        )
        connected, _ = await proxied.connect()
        assert connected
        assert (await proxied.receive_json_from())["type"] == "queue_status"
        await proxied.disconnect()

    asyncio.run(run())


@pytest.mark.django_db(transaction=True)
def test_revoked_session_cannot_receive_task_events(monkeypatch, ws_headers, client):
    monkeypatch.setattr(tasks, "get_task_queue_status", lambda: {"active_tasks": []})

    async def run():
        communicator = WebsocketCommunicator(
            application, "/nassav/ws/tasks/", headers=ws_headers
        )
        connected, _ = await communicator.connect()
        assert connected
        await communicator.receive_json_from()
        await asyncio.to_thread(client.logout)
        await get_channel_layer().group_send(
            "task_updates",
            {
                "type": "task_update",
                "update_type": "progress_update",
                "data": {"percent": 99},
            },
        )
        closing = await communicator.receive_output(timeout=1)
        assert closing["type"] == "websocket.close"
        assert closing["code"] == 4401
        await communicator.wait()

    asyncio.run(run())


@pytest.mark.django_db
def test_first_time_setup_allows_custom_username_and_blocks_repeat_setup():
    browser = Client(enforce_csrf_checks=True)
    session = browser.get("/nassav/api/auth/session")
    assert session.status_code == 200
    assert session.json()["data"] == {
        "authenticated": False,
        "username": None,
        "setup_required": True,
        "profiles": [],
    }
    token = browser.cookies[settings.CSRF_COOKIE_NAME].value

    assert (
        browser.post(
            "/nassav/api/auth/setup",
            {"username": "alice", "password": "secret-pass-123"},
            content_type="application/json",
        ).status_code
        == 403
    )

    assert (
        browser.post(
            "/nassav/api/auth/setup",
            {"username": "   ", "password": "secret-pass-123"},
            content_type="application/json",
            HTTP_X_CSRFTOKEN=token,
        ).status_code
        == 400
    )
    assert (
        browser.post(
            "/nassav/api/auth/setup",
            {"username": "bad name", "password": "secret-pass-123"},
            content_type="application/json",
            HTTP_X_CSRFTOKEN=token,
        ).status_code
        == 400
    )
    assert (
        browser.post(
            "/nassav/api/auth/setup",
            {"username": "alice", "password": "short"},
            content_type="application/json",
            HTTP_X_CSRFTOKEN=token,
        ).status_code
        == 400
    )

    created = browser.post(
        "/nassav/api/auth/setup",
        {"username": "alice", "password": "secret-pass-123", "avatar_color": "blue"},
        content_type="application/json",
        HTTP_X_CSRFTOKEN=token,
    )
    assert created.status_code == 200
    created_data = created.json()["data"]
    assert created_data["authenticated"] is True
    assert created_data["username"] == "alice"
    assert created_data["setup_required"] is False
    assert len(created_data["profiles"]) == 1
    assert created_data["profiles"][0]["username"] == "alice"
    assert created_data["profiles"][0]["avatar_color"] == "blue"
    assert browser.get("/nassav/api/source/cookie").status_code == 200

    token = browser.cookies[settings.CSRF_COOKIE_NAME].value
    repeat = browser.post(
        "/nassav/api/auth/setup",
        {"username": "bob", "password": "secret-pass-456"},
        content_type="application/json",
        HTTP_X_CSRFTOKEN=token,
    )
    assert repeat.status_code == 409
    assert not get_user_model().objects.filter(username="bob").exists()

    assert (
        browser.post("/nassav/api/auth/logout", HTTP_X_CSRFTOKEN=token).status_code
        == 200
    )
    after_logout = browser.get("/nassav/api/auth/session")
    assert after_logout.json()["data"]["authenticated"] is False
    assert after_logout.json()["data"]["setup_required"] is False
    assert after_logout.json()["data"]["profiles"] == created_data["profiles"]

    token = browser.cookies[settings.CSRF_COOKIE_NAME].value
    relogin = browser.post(
        "/nassav/api/auth/login",
        {"username": "alice", "password": "secret-pass-123"},
        content_type="application/json",
        HTTP_X_CSRFTOKEN=token,
    )
    assert relogin.status_code == 200
    assert relogin.json()["data"]["username"] == "alice"
    assert browser.get("/nassav/api/source/cookie").status_code == 200


@pytest.mark.django_db
def test_operator_profile_management_crud_and_guards(operator_user):
    anon = APIClient()
    assert anon.get("/nassav/api/auth/profiles").status_code == 401

    other = get_user_model().objects.create_user("other", password="test-only-password")
    other_client = APIClient()
    other_client.force_login(other)
    assert other_client.get("/nassav/api/auth/profiles").status_code == 403

    client = APIClient()
    client.force_login(operator_user)
    listed = client.get("/nassav/api/auth/profiles")
    assert listed.status_code == 200
    assert len(listed.json()["data"]["profiles"]) == 1

    created = client.post(
        "/nassav/api/auth/profiles",
        {"username": "bob", "password": "bob-password-123", "avatar_color": "emerald"},
        format="json",
    )
    assert created.status_code == 201
    bob_profile = created.json()["data"]["profile"]
    assert bob_profile["username"] == "bob"
    assert bob_profile["avatar_color"] == "emerald"

    updated = client.patch(
        f"/nassav/api/auth/profiles/{bob_profile['id']}",
        {
            "username": "bobby",
            "password": "bobby-password-456",
            "avatar_color": "violet",
        },
        format="json",
    )
    assert updated.status_code == 200
    assert updated.json()["data"]["profile"]["username"] == "bobby"
    assert updated.json()["data"]["profile"]["avatar_color"] == "violet"

    bob_browser = Client(enforce_csrf_checks=True)
    bob_browser.get("/nassav/api/auth/session")
    token = bob_browser.cookies[settings.CSRF_COOKIE_NAME].value
    assert (
        bob_browser.post(
            "/nassav/api/auth/login",
            {"username": "bobby", "password": "bobby-password-456"},
            content_type="application/json",
            HTTP_X_CSRFTOKEN=token,
        ).status_code
        == 200
    )

    assert (
        client.delete(f"/nassav/api/auth/profiles/{operator_user.pk}").status_code
        == 400
    )

    # Rename and reset password of the currently logged-in operator
    self_update = client.patch(
        f"/nassav/api/auth/profiles/{operator_user.pk}",
        {
            "username": "nassav-renamed",
            "password": "self-new-password-789",
            "avatar_color": "amber",
        },
        format="json",
    )
    assert self_update.status_code == 200
    assert self_update.json()["data"]["current_username"] == "nassav-renamed"
    assert client.get("/nassav/api/source/cookie").status_code == 200

    renamed_browser = Client(enforce_csrf_checks=True)
    renamed_browser.get("/nassav/api/auth/session")
    renamed_token = renamed_browser.cookies[settings.CSRF_COOKIE_NAME].value
    assert (
        renamed_browser.post(
            "/nassav/api/auth/login",
            {"username": "nassav-renamed", "password": "self-new-password-789"},
            content_type="application/json",
            HTTP_X_CSRFTOKEN=renamed_token,
        ).status_code
        == 200
    )
    assert (
        client.delete(f"/nassav/api/auth/profiles/{bob_profile['id']}").status_code
        == 200
    )
    assert (
        client.delete(f"/nassav/api/auth/profiles/{operator_user.pk}").status_code
        == 400
    )

    # Rename and reset password of the currently logged-in operator
    self_update = client.patch(
        f"/nassav/api/auth/profiles/{operator_user.pk}",
        {
            "username": "nassav-renamed",
            "password": "self-new-password-789",
            "avatar_color": "amber",
        },
        format="json",
    )
    assert self_update.status_code == 200
    assert self_update.json()["data"]["current_username"] == "nassav-renamed"
    assert client.get("/nassav/api/source/cookie").status_code == 200

    renamed_browser = Client(enforce_csrf_checks=True)
    renamed_browser.get("/nassav/api/auth/session")
    renamed_token = renamed_browser.cookies[settings.CSRF_COOKIE_NAME].value
    assert (
        renamed_browser.post(
            "/nassav/api/auth/login",
            {"username": "nassav-renamed", "password": "self-new-password-789"},
            content_type="application/json",
            HTTP_X_CSRFTOKEN=renamed_token,
        ).status_code
        == 200
    )

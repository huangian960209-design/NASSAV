#!/usr/bin/env python
"""
直向劇院 lookahead 串流視窗。

功能：
1. 測試 Range 分類：檔尾探測、視窗內截斷、緊接預取要等候、大幅 seek 會搬家
2. 測試播放進度前進後才放行下一段
3. 測試串流端點只在帶 lookahead 時截斷，以及播放位置 POST

運行方式：
    uv run pytest tests/test_video_lookahead.py -v
"""

import asyncio

import pytest
from asgiref.sync import async_to_sync
from nassav.video_lookahead import (
    PROBE_MAX_BYTES,
    abandon_lookahead,
    abandon_other_lookaheads,
    classify_range,
    note_playhead,
    parse_lookahead_seconds,
    peek_lookahead_window,
    prefetch_slice_end,
    prepare_lookahead_range,
    reset_lookahead_states,
    slot_epoch,
    wait_for_lookahead_coverage,
    wait_for_lookahead_ready,
    window_at,
    window_for_position,
)


async def _read_streaming_response(response):
    return b"".join([chunk async for chunk in response.streaming_content])


FILE_SIZE = 10_000_000
DURATION = 100
AHEAD = 20


@pytest.fixture(autouse=True)
def _clear_lookahead_state():
    reset_lookahead_states()
    yield
    reset_lookahead_states()


def test_parse_lookahead_seconds_rejects_blank_and_clamps_large_values():
    assert parse_lookahead_seconds(None) is None
    assert parse_lookahead_seconds("") is None
    assert parse_lookahead_seconds("0") is None
    assert parse_lookahead_seconds("nope") is None
    assert parse_lookahead_seconds("20") == 20
    assert parse_lookahead_seconds("99") == 60


def test_classify_range_serves_tail_probe_without_moving_window():
    start = FILE_SIZE - 1000
    decision = classify_range(
        start,
        FILE_SIZE - 1,
        FILE_SIZE,
        DURATION,
        AHEAD,
        0,
        10,
    )

    assert decision.action == "probe"
    assert decision.serve_start == start
    assert decision.serve_end == FILE_SIZE - 1
    assert decision.window_start == 0
    assert decision.window_end == 10
    assert 1000 <= PROBE_MAX_BYTES


def test_classify_range_truncates_open_request_at_window_end():
    window_start, window_end = window_at(FILE_SIZE, DURATION, AHEAD, 0)
    decision = classify_range(
        0,
        FILE_SIZE - 1,
        FILE_SIZE,
        DURATION,
        AHEAD,
        window_start,
        window_end,
    )

    assert decision.action == "serve"
    assert decision.serve_end == window_end
    assert decision.serve_end < FILE_SIZE - 1


def test_classify_range_waits_for_adjacent_prefetch_and_seeks_when_gap_is_large():
    _, window_end = window_at(FILE_SIZE, DURATION, AHEAD, 0)
    waiting = classify_range(
        window_end + 1,
        FILE_SIZE - 1,
        FILE_SIZE,
        DURATION,
        AHEAD,
        0,
        window_end,
    )
    assert waiting.action == "wait"

    jump_start = FILE_SIZE // 2
    jumped = classify_range(
        jump_start,
        FILE_SIZE - 1,
        FILE_SIZE,
        DURATION,
        AHEAD,
        0,
        window_end,
    )
    assert jumped.action == "seek"
    assert jumped.window_start == jump_start
    assert jumped.serve_end < FILE_SIZE - 1


def test_file_header_does_not_steal_a_clip_window():
    cue = 40
    expected = window_for_position(FILE_SIZE, DURATION, AHEAD, cue)
    assert expected[0] > PROBE_MAX_BYTES

    header = prepare_lookahead_range(
        "session",
        "ABC-123",
        FILE_SIZE,
        DURATION,
        AHEAD,
        0,
        FILE_SIZE - 1,
        cue,
    )
    assert header.action == "probe"
    assert header.serve_end == PROBE_MAX_BYTES - 1
    assert peek_lookahead_window("session", "ABC-123", cue) == expected
    assert peek_lookahead_window("session", "ABC-123") is None

    media = prepare_lookahead_range(
        "session",
        "ABC-123",
        FILE_SIZE,
        DURATION,
        AHEAD,
        expected[0],
        FILE_SIZE - 1,
        cue,
    )
    assert media.action == "serve"
    assert media.serve_end == expected[1]
    assert peek_lookahead_window("session", "ABC-123", cue) == expected


def test_prefetch_stays_blocked_until_playhead_advances():
    _, window_end = window_at(FILE_SIZE, DURATION, AHEAD, 0)
    slice_end = window_end + 1

    async def scenario():
        decision = prepare_lookahead_range(
            "session",
            "abc-123",
            FILE_SIZE,
            DURATION,
            AHEAD,
            window_end + 1,
            FILE_SIZE - 1,
        )
        assert decision.action == "wait"
        pending = asyncio.create_task(
            wait_for_lookahead_coverage(
                "session",
                "ABC-123",
                window_end + 1,
                slice_end,
                poll_seconds=0.01,
            )
        )
        await asyncio.sleep(0.05)
        assert not pending.done()

        note_playhead("session", "ABC-123", FILE_SIZE, DURATION, AHEAD, 5)
        assert await asyncio.wait_for(pending, timeout=1) == "covered"

    asyncio.run(scenario())


def test_waiting_prefetch_does_not_pull_a_forward_window_backward():
    _, window_end = window_at(FILE_SIZE, DURATION, AHEAD, 0)
    prepare_lookahead_range(
        "session",
        "ABC-123",
        FILE_SIZE,
        DURATION,
        AHEAD,
        window_end + 1,
        FILE_SIZE - 1,
    )
    note_playhead("session", "ABC-123", FILE_SIZE, DURATION, AHEAD, 80)

    window = peek_lookahead_window("session", "ABC-123")
    assert window == window_for_position(FILE_SIZE, DURATION, AHEAD, 80)

    async def scenario():
        result = await asyncio.wait_for(
            wait_for_lookahead_coverage(
                "session",
                "ABC-123",
                window_end + 1,
                window_end + 1,
                poll_seconds=0.01,
            ),
            timeout=1,
        )
        assert result == "abandoned"

    asyncio.run(scenario())


def test_abandon_lookahead_releases_a_waiting_stream():
    _, window_end = window_at(FILE_SIZE, DURATION, AHEAD, 0)

    async def scenario():
        decision = prepare_lookahead_range(
            "session",
            "ABC-123",
            FILE_SIZE,
            DURATION,
            AHEAD,
            window_end + 1,
            FILE_SIZE - 1,
        )
        assert decision.action == "wait"
        pending = asyncio.create_task(
            wait_for_lookahead_ready(
                "session",
                "ABC-123",
                window_end + 1,
                poll_seconds=0.01,
                hold_seconds=5,
            )
        )
        await asyncio.sleep(0.05)
        assert not pending.done()
        assert abandon_lookahead("session", "ABC-123") is True
        status, _covered = await asyncio.wait_for(pending, timeout=1)
        assert status == "abandoned"

    asyncio.run(scenario())


def test_abandon_other_lookaheads_keeps_only_the_new_clip():
    prepare_lookahead_range("session", "OLD-1", FILE_SIZE, DURATION, AHEAD, 0, 100)
    prepare_lookahead_range("session", "NEW-2", FILE_SIZE, DURATION, AHEAD, 0, 100)
    old_epoch = slot_epoch("session", "OLD-1")
    new_epoch = slot_epoch("session", "NEW-2")
    abandon_other_lookaheads("session", "NEW-2")
    assert slot_epoch("session", "OLD-1") == old_epoch + 1
    assert slot_epoch("session", "NEW-2") == new_epoch


def _sparse_video(tmp_path, size):
    path = tmp_path / "TST-VID.mp4"
    with path.open("wb") as handle:
        handle.seek(size - 1)
        handle.write(b"\0")
    return path


@pytest.mark.django_db
def test_lookahead_stream_stops_at_window_instead_of_eof(
    api_client, resource_factory, tmp_path, settings
):
    settings.VIDEO_DIR = str(tmp_path)
    _sparse_video(tmp_path, FILE_SIZE)
    resource_factory(avid="TST-VID", duration=DURATION)
    _, window_end = window_at(FILE_SIZE, DURATION, AHEAD, 0)

    response = api_client.get(
        "/nassav/api/downloads/TST-VID/stream",
        {"lookahead": AHEAD},
        HTTP_RANGE="bytes=0-",
    )

    assert response.status_code == 206
    assert response["Content-Range"] == f"bytes 0-{window_end}/{FILE_SIZE}"
    assert int(response["Content-Length"]) == window_end + 1
    response.close()


@pytest.mark.django_db
def test_stream_without_lookahead_still_returns_the_whole_file(
    api_client, tmp_path, settings
):
    settings.VIDEO_DIR = str(tmp_path)
    payload = b"0123456789"
    (tmp_path / "TST-VID.mp4").write_bytes(payload)

    response = api_client.get("/nassav/api/downloads/TST-VID/stream")

    assert response.status_code == 200
    assert response["Content-Length"] == str(len(payload))
    assert async_to_sync(_read_streaming_response)(response) == payload


@pytest.mark.django_db
def test_lookahead_without_duration_falls_back_to_full_stream(
    api_client, resource_factory, tmp_path, settings
):
    settings.VIDEO_DIR = str(tmp_path)
    payload = b"0123456789"
    (tmp_path / "TST-VID.mp4").write_bytes(payload)
    resource_factory(avid="TST-VID", duration=None)

    response = api_client.get(
        "/nassav/api/downloads/TST-VID/stream",
        {"lookahead": AHEAD},
    )

    assert response.status_code == 200
    assert response["Content-Length"] == str(len(payload))
    assert async_to_sync(_read_streaming_response)(response) == payload


@pytest.mark.django_db
def test_lookahead_post_moves_the_window(
    api_client, resource_factory, tmp_path, settings
):
    settings.VIDEO_DIR = str(tmp_path)
    _sparse_video(tmp_path, FILE_SIZE)
    resource_factory(avid="TST-VID", duration=DURATION)
    expected_start, expected_end = window_for_position(FILE_SIZE, DURATION, AHEAD, 40)

    posted = api_client.post(
        "/nassav/api/downloads/TST-VID/lookahead",
        {"position_seconds": 40},
        format="json",
    )

    assert posted.status_code == 200
    body = posted.json()
    assert body["data"]["enabled"] is True
    assert body["data"]["window_start"] == expected_start
    assert body["data"]["window_end"] == expected_end
    assert expected_end < FILE_SIZE - 1

    response = api_client.get(
        "/nassav/api/downloads/TST-VID/stream",
        {"lookahead": AHEAD},
        HTTP_RANGE=f"bytes={expected_start}-",
    )
    assert response.status_code == 206
    assert (
        response["Content-Range"]
        == f"bytes {expected_start}-{expected_end}/{FILE_SIZE}"
    )
    response.close()


@pytest.mark.django_db
def test_lookahead_post_uses_the_requested_window(
    api_client, resource_factory, tmp_path, settings
):
    settings.VIDEO_DIR = str(tmp_path)
    _sparse_video(tmp_path, FILE_SIZE)
    resource_factory(avid="TST-VID", duration=DURATION)
    expected_start, expected_end = window_for_position(FILE_SIZE, DURATION, 60, 40)
    shorter_end = window_for_position(FILE_SIZE, DURATION, AHEAD, 40)[1]

    posted = api_client.post(
        "/nassav/api/downloads/TST-VID/lookahead",
        {"position_seconds": 40, "lookahead_seconds": 60, "cue_seconds": 12},
        format="json",
    )

    assert posted.status_code == 200
    body = posted.json()
    assert body["data"]["window_start"] == expected_start
    assert body["data"]["window_end"] == expected_end
    assert expected_end > shorter_end


@pytest.mark.django_db
def test_adjacent_prefetch_promises_a_short_slice(
    api_client, resource_factory, tmp_path, settings
):
    settings.VIDEO_DIR = str(tmp_path)
    _sparse_video(tmp_path, FILE_SIZE)
    resource_factory(avid="TST-VID", duration=DURATION)
    _, window_end = window_at(FILE_SIZE, DURATION, AHEAD, 0)
    start = window_end + 1
    slice_end = prefetch_slice_end(start, FILE_SIZE - 1, FILE_SIZE, DURATION, AHEAD)

    response = api_client.get(
        "/nassav/api/downloads/TST-VID/stream",
        {"lookahead": AHEAD},
        HTTP_RANGE=f"bytes={start}-",
    )

    assert response.status_code == 206
    assert response["Content-Range"] == f"bytes {start}-{slice_end}/{FILE_SIZE}"
    assert "Content-Length" not in response
    assert slice_end < FILE_SIZE - 1
    response.close()


@pytest.mark.django_db
def test_lookahead_post_rejects_bad_position_and_missing_file(
    api_client, tmp_path, settings
):
    settings.VIDEO_DIR = str(tmp_path)
    missing = api_client.post(
        "/nassav/api/downloads/TST-VID/lookahead",
        {"position_seconds": 1},
        format="json",
    )
    assert missing.status_code == 404

    (tmp_path / "TST-VID.mp4").write_bytes(b"0123456789")
    invalid = api_client.post(
        "/nassav/api/downloads/TST-VID/lookahead",
        {"position_seconds": -1},
        format="json",
    )
    assert invalid.status_code == 400


@pytest.mark.django_db
def test_lookahead_post_release_ends_without_a_file(api_client):
    posted = api_client.post(
        "/nassav/api/downloads/TST-VID/lookahead",
        {"release": True, "cue_seconds": 12},
        format="json",
    )

    assert posted.status_code == 200
    assert posted.json()["data"]["released"] is True


@pytest.mark.django_db
def test_progress_keeps_next_clip_prefetch_alive(
    api_client, resource_factory, tmp_path, settings
):
    settings.VIDEO_DIR = str(tmp_path)
    _sparse_video(tmp_path, FILE_SIZE)
    resource_factory(avid="TST-VID", duration=DURATION)
    session = api_client.session
    session.save()
    key = session.session_key
    prepare_lookahead_range(key, "NEXT-1", FILE_SIZE, DURATION, AHEAD, 0, 100)
    before = slot_epoch(key, "NEXT-1")
    posted = api_client.post(
        "/nassav/api/downloads/TST-VID/lookahead",
        {"position_seconds": 10},
        format="json",
    )
    assert posted.status_code == 200
    assert slot_epoch(key, "NEXT-1") == before


def test_released_stream_sends_no_more_bytes(tmp_path):
    from nassav.download_stream import DownloadStreamView

    path = _sparse_video(tmp_path, FILE_SIZE)
    prepare_lookahead_range("session", "TST-VID", FILE_SIZE, DURATION, AHEAD, 0, 100)
    epoch = slot_epoch("session", "TST-VID")
    abandon_lookahead("session", "TST-VID")

    async def read():
        return b"".join(
            [
                chunk
                async for chunk in DownloadStreamView()._iter_window(
                    path, 0, 100, "session", "TST-VID", None, epoch, False
                )
            ]
        )

    assert asyncio.run(read()) == b""


def test_partial_chunk_wait_yields_to_progress_updates():
    _, end = note_playhead("session", "ABC-123", FILE_SIZE, DURATION, AHEAD, 0)

    async def scenario():
        pending = asyncio.create_task(
            wait_for_lookahead_coverage(
                "session", "ABC-123", end - 10, end + 10, poll_seconds=0.01
            )
        )
        await asyncio.sleep(0.03)
        assert not pending.done()
        note_playhead("session", "ABC-123", FILE_SIZE, DURATION, AHEAD, 1)
        assert await asyncio.wait_for(pending, 1) == "covered"

    asyncio.run(scenario())

"""直向劇院的串流視窗：只放行播放位置之後約 20 秒。"""

from __future__ import annotations

import asyncio
import math
import re
import struct
import threading
import time
from dataclasses import dataclass
from pathlib import Path

# faststart 已把 moov 放到檔頭，首個視窗不必再替檔尾 moov 預留大量空間，
# 這裡只留半 MiB 吸收碼率起伏與關鍵影格對齊，讓 canplay 更快觸發。
HEADER_SLACK_BYTES = 512 * 1024
BITRATE_MARGIN = 1.5
PREFETCH_GAP_SECONDS = 2
PROBE_MAX_BYTES = 2 * 1024 * 1024
LOOKAHEAD_POLL_SECONDS = 0.05
LOOKAHEAD_HOLD_SECONDS = 2.5

_guard = threading.Lock()
_slots: dict[tuple[str, str, str], LookaheadSlot] = {}


def parse_cue_seconds(value) -> float | None:
    if value is None or value == "":
        return None
    try:
        cue = float(value)
    except (TypeError, ValueError):
        return None
    if not math.isfinite(cue) or cue < 0:
        return None
    return cue


def parse_lookahead_seconds(value) -> int | None:
    """查詢參數存在且為正整數時才啟用；過大的值收斂到 60 秒。"""
    if value is None or value == "":
        return None
    try:
        seconds = int(value)
    except (TypeError, ValueError):
        return None
    if seconds <= 0:
        return None
    return min(seconds, 60)


def media_bytes(file_size: int, duration_seconds: int, seconds: float) -> int:
    if file_size <= 0 or duration_seconds <= 0 or seconds <= 0:
        return 0
    return max(1, int(file_size * seconds / duration_seconds))


def window_budget(file_size: int, duration_seconds: int, ahead_seconds: int) -> int:
    media = media_bytes(file_size, duration_seconds, ahead_seconds)
    cushion = int(media * BITRATE_MARGIN)
    return min(file_size, max(media, cushion) + HEADER_SLACK_BYTES)


def window_at(
    file_size: int,
    duration_seconds: int,
    ahead_seconds: int,
    start_byte: int,
) -> tuple[int, int]:
    if file_size <= 0:
        return 0, 0
    start = min(max(0, int(start_byte)), file_size - 1)
    budget = max(1, window_budget(file_size, duration_seconds, ahead_seconds))
    end = min(file_size - 1, start + budget - 1)
    return start, end


def window_for_position(
    file_size: int,
    duration_seconds: int,
    ahead_seconds: int,
    position_seconds: float,
) -> tuple[int, int]:
    if file_size <= 0:
        return 0, 0
    if duration_seconds <= 0:
        return 0, file_size - 1
    position = min(max(0.0, float(position_seconds)), float(duration_seconds))
    start = min(file_size - 1, int(file_size * position / duration_seconds))
    return window_at(file_size, duration_seconds, ahead_seconds, start)


def is_tail_probe(start: int, end: int, file_size: int) -> bool:
    """檔尾的短 Range 多半是 moov，照實回傳，不推動播放視窗。"""
    if file_size <= 0 or start < 0 or end < start or end >= file_size:
        return False
    length = end - start + 1
    if length > PROBE_MAX_BYTES:
        return False
    return start >= max(0, file_size - PROBE_MAX_BYTES)


@dataclass(frozen=True)
class LookaheadDecision:
    action: str
    serve_start: int
    serve_end: int
    window_start: int
    window_end: int


def classify_range(
    start: int,
    end: int,
    file_size: int,
    duration_seconds: int,
    ahead_seconds: int,
    window_start: int,
    window_end: int,
) -> LookaheadDecision:
    if is_tail_probe(start, end, file_size):
        return LookaheadDecision("probe", start, end, window_start, window_end)

    if start == 0 and window_start > PROBE_MAX_BYTES:
        return LookaheadDecision(
            "probe",
            0,
            min(end, PROBE_MAX_BYTES - 1),
            window_start,
            window_end,
        )

    if window_start <= start <= window_end:
        return LookaheadDecision(
            "serve",
            start,
            min(end, window_end),
            window_start,
            window_end,
        )

    prefetch_gap = media_bytes(file_size, duration_seconds, PREFETCH_GAP_SECONDS)
    gap = start - (window_end + 1)
    if 0 <= gap <= prefetch_gap:
        return LookaheadDecision("wait", start, end, window_start, window_end)

    new_start, new_end = window_at(file_size, duration_seconds, ahead_seconds, start)
    return LookaheadDecision(
        "seek",
        start,
        min(end, new_end),
        new_start,
        new_end,
    )


def prefetch_slice_end(
    start: int,
    requested_end: int,
    file_size: int,
    duration_seconds: int,
    ahead_seconds: int,
) -> int:
    """下一段最多再承諾一個播放緩衝，實際位元組會跟著進度慢慢送出。"""
    budget = max(1, window_budget(file_size, duration_seconds, ahead_seconds))
    return min(requested_end, start + budget - 1)


class LookaheadSlot:
    def __init__(
        self,
        file_size: int,
        duration: int,
        ahead: int,
        cue_seconds: float | None = None,
    ) -> None:
        self.file_size = file_size
        self.duration = duration
        self.ahead = ahead
        self.epoch = 0
        if cue_seconds is None:
            self.window_start, self.window_end = window_at(
                file_size, duration, ahead, 0
            )
        else:
            self.window_start, self.window_end = window_for_position(
                file_size,
                duration,
                ahead,
                cue_seconds,
            )


def reset_lookahead_states() -> None:
    with _guard:
        _slots.clear()


def abandon_lookahead(
    session_key: str,
    avid: str,
    cue_seconds: float | None = None,
) -> bool:
    """結束這個片段還掛著的串流。滑走後伺服器要自己把連線收掉，瀏覽器才還得了名額。"""
    with _guard:
        slot = _slots.get(_key(session_key, avid, cue_seconds))
        if slot is None:
            return False
        slot.epoch += 1
        return True


def abandon_other_lookaheads(
    session_key: str,
    avid: str,
    cue_seconds: float | None = None,
) -> None:
    """新的一段開始播時，停掉這個登入會話裡其他還在傳的片段。"""
    keep = _key(session_key, avid, cue_seconds)
    with _guard:
        for key, slot in _slots.items():
            if key[0] != session_key or key == keep:
                continue
            slot.epoch += 1


def slot_epoch(
    session_key: str,
    avid: str,
    cue_seconds: float | None = None,
) -> int:
    with _guard:
        slot = _slots.get(_key(session_key, avid, cue_seconds))
        if slot is None:
            return 0
        return slot.epoch


def peek_lookahead_window(
    session_key: str,
    avid: str,
    cue_seconds: float | None = None,
) -> tuple[int, int] | None:
    with _guard:
        slot = _slots.get(_key(session_key, avid, cue_seconds))
        if slot is None:
            return None
        return slot.window_start, slot.window_end


def note_playhead(
    session_key: str,
    avid: str,
    file_size: int,
    duration_seconds: int,
    ahead_seconds: int,
    position_seconds: float,
    cue_seconds: float | None = None,
) -> tuple[int, int]:
    with _guard:
        slot = _slot(
            session_key,
            avid,
            file_size,
            duration_seconds,
            ahead_seconds,
            cue_seconds,
        )
        start, end = window_for_position(
            file_size,
            duration_seconds,
            ahead_seconds,
            position_seconds,
        )
        slot.window_start = start
        slot.window_end = end
        return start, end


def prepare_lookahead_range(
    session_key: str,
    avid: str,
    file_size: int,
    duration_seconds: int,
    ahead_seconds: int,
    start: int,
    end: int,
    cue_seconds: float | None = None,
) -> LookaheadDecision:
    """分類這次 Range。明顯跳轉會把視窗搬到新起點；緊接預取不會。"""
    with _guard:
        slot = _slot(
            session_key,
            avid,
            file_size,
            duration_seconds,
            ahead_seconds,
            cue_seconds,
        )
        decision = classify_range(
            start,
            end,
            file_size,
            duration_seconds,
            ahead_seconds,
            slot.window_start,
            slot.window_end,
        )
        if decision.action == "seek":
            slot.window_start = decision.window_start
            slot.window_end = decision.window_end
        return decision


async def wait_for_lookahead_coverage(
    session_key: str,
    avid: str,
    start: int,
    end: int,
    poll_seconds: float = LOOKAHEAD_POLL_SECONDS,
    cue_seconds: float | None = None,
) -> str:
    """等到視窗蓋住這段，或視窗已經整段跳到更後面。"""
    while True:
        status, covered_end = await wait_for_lookahead_ready(
            session_key,
            avid,
            start,
            poll_seconds,
            cue_seconds,
        )
        if status != "ready":
            return "abandoned"
        if covered_end >= end:
            return "covered"
        # A partial chunk may start inside the window but end outside it.
        # Yield before polling again so progress POSTs can advance the window.
        await asyncio.sleep(poll_seconds)


async def wait_for_lookahead_ready(
    session_key: str,
    avid: str,
    start: int,
    poll_seconds: float = LOOKAHEAD_POLL_SECONDS,
    cue_seconds: float | None = None,
    hold_seconds: float = LOOKAHEAD_HOLD_SECONDS,
) -> tuple[str, int]:
    """播放位置一蓋到這個位元組就回傳目前可送到哪。

    視窗一直沒蓋過來就結束這條回應。滑走後若沒有人再推進，連線不能一直占著。
    """
    epoch = slot_epoch(session_key, avid, cue_seconds)
    deadline = time.monotonic() + max(0.0, hold_seconds)
    while True:
        if slot_epoch(session_key, avid, cue_seconds) != epoch:
            return "abandoned", 0
        window = peek_lookahead_window(session_key, avid, cue_seconds)
        if window and window[0] <= start <= window[1]:
            return "ready", window[1]
        if window and window[0] > start:
            return "abandoned", window[0]
        if time.monotonic() >= deadline:
            return "abandoned", 0
        await asyncio.sleep(poll_seconds)


_MP4_DURATION_CACHE_MAX = 2048
_mp4_duration_cache: dict[tuple[str, int, int], int | None] = {}
_mp4_duration_lock = threading.Lock()


def _iter_mp4_boxes(fh, start: int, end: int):
    pos = start
    while pos + 8 <= end:
        fh.seek(pos)
        header = fh.read(8)
        if len(header) < 8:
            break
        size, box_type = struct.unpack(">I4s", header)
        header_size = 8
        if size == 1:
            ext = fh.read(8)
            if len(ext) < 8:
                break
            size = struct.unpack(">Q", ext)[0]
            header_size = 16
        elif size == 0:
            size = end - pos
        if size < header_size or pos + size > end:
            break
        yield box_type, pos + header_size, pos + size
        pos += size


def mp4_duration_seconds(path: Path) -> int | None:
    """從 MP4 moov/mvhd box 直接讀取實際片長（秒），失敗時回傳 None。"""
    try:
        st = path.stat()
    except OSError:
        return None
    cache_key = (str(path), st.st_mtime_ns, st.st_size)
    with _mp4_duration_lock:
        if cache_key in _mp4_duration_cache:
            return _mp4_duration_cache[cache_key]

    result: int | None = None
    try:
        with path.open("rb") as fh:
            for box_type, data_start, box_end in _iter_mp4_boxes(fh, 0, st.st_size):
                if box_type != b"moov":
                    continue
                for child_type, child_start, child_end in _iter_mp4_boxes(
                    fh, data_start, box_end
                ):
                    if child_type != b"mvhd":
                        continue
                    fh.seek(child_start)
                    head = fh.read(4)
                    if len(head) < 4:
                        break
                    version = head[0]
                    if version == 0 and child_start + 20 <= child_end:
                        fh.seek(child_start + 12)
                        timescale, raw_duration = struct.unpack(">II", fh.read(8))
                        if timescale > 0:
                            result = max(0, int(raw_duration // timescale))
                    elif version == 1 and child_start + 32 <= child_end:
                        fh.seek(child_start + 20)
                        timescale, raw_duration = struct.unpack(">IQ", fh.read(12))
                        if timescale > 0:
                            result = max(0, int(raw_duration // timescale))
                    break
                break
    except (OSError, struct.error):
        result = None

    with _mp4_duration_lock:
        if len(_mp4_duration_cache) >= _MP4_DURATION_CACHE_MAX:
            _mp4_duration_cache.clear()
        _mp4_duration_cache[cache_key] = result
    return result


def video_duration_seconds(avid: str, path: Path | None = None) -> int:
    resolved_path = path
    if resolved_path is None and re.fullmatch(r"[A-Za-z0-9_-]+", avid or ""):
        from django.conf import settings

        candidate = Path(settings.VIDEO_DIR) / f"{avid.upper()}.mp4"
        if candidate.is_file():
            resolved_path = candidate
    if resolved_path is not None:
        actual = mp4_duration_seconds(resolved_path)
        if actual is not None and actual > 0:
            return actual

    from nassav.models import AVResource

    value = (
        AVResource.objects.filter(avid=avid).values_list("duration", flat=True).first()
    )
    try:
        duration = int(value or 0)
    except (TypeError, ValueError):
        return 0
    return max(0, duration)


def session_key_from(request) -> str:
    session = request.session
    if not session.session_key:
        session.save()
    return str(session.session_key or "")


def finite_position(value) -> float | None:
    try:
        position = float(value)
    except (TypeError, ValueError):
        return None
    if not math.isfinite(position) or position < 0:
        return None
    return position


def _cue_token(cue_seconds: float | None) -> str:
    if cue_seconds is None:
        return ""
    return str(int(round(float(cue_seconds) * 1000)))


def _key(
    session_key: str,
    avid: str,
    cue_seconds: float | None = None,
) -> tuple[str, str, str]:
    return session_key, avid.upper(), _cue_token(cue_seconds)


def _slot(
    session_key: str,
    avid: str,
    file_size: int,
    duration: int,
    ahead: int,
    cue_seconds: float | None = None,
) -> LookaheadSlot:
    key = _key(session_key, avid, cue_seconds)
    slot = _slots.get(key)
    if (
        slot is None
        or slot.file_size != file_size
        or slot.duration != duration
        or slot.ahead != ahead
    ):
        slot = LookaheadSlot(file_size, duration, ahead, cue_seconds)
        _slots[key] = slot
    return slot

"""追蹤並釋放目前由 API 開啟的本機影片串流。"""

from __future__ import annotations

from collections import defaultdict
from collections.abc import Iterator
from contextlib import contextmanager
from pathlib import Path
from threading import RLock
from typing import BinaryIO

_lock = RLock()
_active_streams: dict[str, set[BinaryIO]] = defaultdict(set)
_blocked_paths: dict[str, int] = defaultdict(int)


def _path_key(path: Path | str) -> str:
    return str(Path(path).resolve()).casefold()


def open_registered_video_file(path: Path | str) -> BinaryIO:
    """開啟影片並登記控制代碼；刪除期間拒絕建立新串流。"""
    target = Path(path)
    key = _path_key(target)
    with _lock:
        if _blocked_paths.get(key, 0):
            raise FileNotFoundError(target)
        video_file = target.open("rb")
        _active_streams[key].add(video_file)
        return video_file


def unregister_video_file(path: Path | str, video_file: BinaryIO) -> None:
    key = _path_key(path)
    with _lock:
        streams = _active_streams.get(key)
        if not streams:
            return
        streams.discard(video_file)
        if not streams:
            _active_streams.pop(key, None)


@contextmanager
def suspend_video_streams(path: Path | str) -> Iterator[int]:
    """
    暫停指定影片的新串流，並主動關閉目前由此程序持有的所有控制代碼。

    context 存續期間不允許重新開啟同一路徑，避免釋放後與刪除之間的競態。
    """
    key = _path_key(path)
    with _lock:
        _blocked_paths[key] += 1
        streams = tuple(_active_streams.pop(key, ()))

    for video_file in streams:
        try:
            video_file.close()
        except OSError:
            pass

    try:
        yield len(streams)
    finally:
        with _lock:
            remaining = _blocked_paths[key] - 1
            if remaining > 0:
                _blocked_paths[key] = remaining
            else:
                _blocked_paths.pop(key, None)

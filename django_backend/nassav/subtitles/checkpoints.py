"""Bounded, complete native JSON and atomically verified window checkpoints."""

from abc import ABC, abstractmethod
from contextlib import nullcontext
import ctypes
from ctypes import wintypes
import hashlib
import json
import os
from pathlib import Path

LIMIT = 32 * 1024 * 1024


def read_json(path, *, running=False, observer=None):
    """During Windows inference, refuse files still held open by a writer."""
    path = Path(path)
    if path.stat().st_size > LIMIT:
        raise ValueError("ASR JSON exceeds checkpoint limit")
    if running:
        if os.name != "nt":
            raise OSError("Incremental reads require proven writer closure")
        import msvcrt

        api = ctypes.WinDLL("kernel32", use_last_error=True)
        api.CreateFileW.restype = wintypes.HANDLE
        api.CreateFileW.argtypes = [
            wintypes.LPCWSTR,
            wintypes.DWORD,
            wintypes.DWORD,
            ctypes.c_void_p,
            wintypes.DWORD,
            wintypes.DWORD,
            wintypes.HANDLE,
        ]
        api.CloseHandle.argtypes = [wintypes.HANDLE]
        # FILE_SHARE_READ deliberately excludes WRITE and DELETE.
        if observer:
            observer.counters["writer_handle_checks"] += 1
        with observer.measure("writer_handle_check") if observer else nullcontext():
            handle = api.CreateFileW(str(path), 0x80000000, 1, None, 3, 0x80, None)
        if handle == ctypes.c_void_p(-1).value:
            raise ctypes.WinError(ctypes.get_last_error())
        try:
            fd = msvcrt.open_osfhandle(handle, os.O_RDONLY | os.O_BINARY)
        except BaseException:
            api.CloseHandle(handle)
            raise
        stream = os.fdopen(fd, "rb")
    else:
        stream = path.open("rb")
    with (
        stream,
        observer.measure("checkpoint_file_read") if observer else nullcontext(),
    ):
        data = stream.read(LIMIT + 1)
    if len(data) > LIMIT:
        raise ValueError("ASR JSON exceeds checkpoint limit")

    def reject(value):
        raise ValueError("Non-finite ASR JSON")

    with observer.measure("checkpoint_json_parse") if observer else nullcontext():
        payload = json.loads(data.decode("utf-8"), parse_constant=reject)
    if not isinstance(payload, dict):
        raise ValueError("ASR JSON must be an object")
    return payload


def checksum(payload):
    return hashlib.sha256(
        json.dumps(
            payload, sort_keys=True, ensure_ascii=False, allow_nan=False
        ).encode()
    ).hexdigest()


class WindowCheckpointStore(ABC):
    @abstractmethod
    def load(self, path, key, *, legacy=False):
        """Read and verify an immutable result before the timing parser checks it."""

    @abstractmethod
    def save(self, path, key, payload):
        """Publish a complete payload atomically; never count a partial JSON file."""


class VerifiedWindowStore(WindowCheckpointStore):
    def __init__(self, atomic_write):
        self.atomic_write = atomic_write

    def load(self, path, key, *, legacy=False):
        payload = read_json(path)
        metadata = payload.pop("nassav_checkpoint", None)
        if not legacy and metadata != {
            "version": 2,
            "key": key,
            "sha256": checksum(payload),
        }:
            raise ValueError("Checkpoint identity or content differs")
        return payload

    def save(self, path, key, payload):
        payload = {k: v for k, v in payload.items() if k != "nassav_checkpoint"}
        metadata = {"version": 2, "key": key, "sha256": checksum(payload)}
        Path(path).parent.mkdir(parents=True, exist_ok=True)
        self.atomic_write(
            str(path),
            json.dumps(
                dict(payload, nassav_checkpoint=metadata),
                ensure_ascii=False,
                allow_nan=False,
            ),
        )

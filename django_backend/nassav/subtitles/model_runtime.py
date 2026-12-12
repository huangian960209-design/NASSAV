"""Task-owned Ollama instances; never unload models on the shared endpoint.

Immutable model blobs are hardlinked into a private catalog. An ephemeral
loopback server belongs to one translation phase, under the cross-DataDir GPU
lease. Windows Job ownership also releases its model runners on parent death.
"""

import ctypes
from ctypes import wintypes
import hashlib
import json
import logging
import os
from pathlib import Path
import re
import shutil
import socket
import subprocess
import threading
import time
from abc import ABC, abstractmethod
from contextlib import contextmanager

import requests

LOG = logging.getLogger(__name__)
SHARED_ENDPOINT = "http://127.0.0.1:11434"
MODELS = {"nassav-hymt3:7b-q4", "nassav-hymt3:1.8b-q4"}


class ModelIdentityError(ValueError):
    """Never use a different shared model after identity verification fails."""


def listener_pid(port):
    """Prove Windows loopback listener ownership independently of HTTP replies."""

    class Row(ctypes.Structure):
        _fields_ = [
            (name, wintypes.DWORD)
            for name in (
                "state",
                "address",
                "port",
                "remote_address",
                "remote_port",
                "pid",
            )
        ]

    api = ctypes.WinDLL("iphlpapi").GetExtendedTcpTable
    api.argtypes = [
        ctypes.c_void_p,
        ctypes.POINTER(wintypes.DWORD),
        wintypes.BOOL,
        wintypes.ULONG,
        ctypes.c_int,
        wintypes.ULONG,
    ]
    size = wintypes.DWORD()
    if api(None, ctypes.byref(size), False, 2, 3, 0) not in (0, 122):
        raise OSError("Cannot inspect owned listener")
    buffer = ctypes.create_string_buffer(size.value)
    if api(buffer, ctypes.byref(size), False, 2, 3, 0):
        raise OSError("Cannot inspect owned listener")
    count = wintypes.DWORD.from_buffer(buffer).value
    for index in range(count):
        row = Row.from_buffer(
            buffer, ctypes.sizeof(wintypes.DWORD) + index * ctypes.sizeof(Row)
        )
        if (
            row.address == int.from_bytes(socket.inet_aton("127.0.0.1"), "little")
            and socket.ntohs(row.port & 0xFFFF) == port
        ):
            return row.pid
    return None


class OwnedJob:
    """Kill only the private server tree if its owning Python process exits."""

    def __init__(self, process):
        if os.name != "nt":
            raise OSError("Owned Ollama currently requires Windows Job support")

        class Basic(ctypes.Structure):
            _fields_ = [
                ("process_time", ctypes.c_int64),
                ("job_time", ctypes.c_int64),
                ("flags", wintypes.DWORD),
                ("min_ws", ctypes.c_size_t),
                ("max_ws", ctypes.c_size_t),
                ("active", wintypes.DWORD),
                ("affinity", ctypes.c_size_t),
                ("priority", wintypes.DWORD),
                ("scheduling", wintypes.DWORD),
            ]

        class Extended(ctypes.Structure):
            _fields_ = [
                ("basic", Basic),
                ("io", ctypes.c_uint64 * 6),
                ("process_memory", ctypes.c_size_t),
                ("job_memory", ctypes.c_size_t),
                ("peak_process", ctypes.c_size_t),
                ("peak_job", ctypes.c_size_t),
            ]

        self.kernel = ctypes.WinDLL("kernel32", use_last_error=True)
        self.kernel.CreateJobObjectW.restype = wintypes.HANDLE
        self.kernel.CreateJobObjectW.argtypes = [ctypes.c_void_p, wintypes.LPCWSTR]
        self.kernel.SetInformationJobObject.argtypes = [
            wintypes.HANDLE,
            ctypes.c_int,
            ctypes.c_void_p,
            wintypes.DWORD,
        ]
        self.kernel.OpenProcess.restype = wintypes.HANDLE
        self.kernel.OpenProcess.argtypes = [
            wintypes.DWORD,
            wintypes.BOOL,
            wintypes.DWORD,
        ]
        self.kernel.AssignProcessToJobObject.argtypes = [
            wintypes.HANDLE,
            wintypes.HANDLE,
        ]
        self.kernel.CloseHandle.argtypes = [wintypes.HANDLE]
        self.handle = self.kernel.CreateJobObjectW(None, None)
        limits = Extended()
        limits.basic.flags = 0x2000  # JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE
        try:
            if not self.handle or not self.kernel.SetInformationJobObject(
                self.handle, 9, ctypes.byref(limits), ctypes.sizeof(limits)
            ):
                raise ctypes.WinError(ctypes.get_last_error())
            child = self.kernel.OpenProcess(0x0100 | 0x0001, False, process.pid)
            try:
                if not child or not self.kernel.AssignProcessToJobObject(
                    self.handle, child
                ):
                    raise ctypes.WinError(ctypes.get_last_error())
            finally:
                if child:
                    self.kernel.CloseHandle(child)
        except BaseException:
            self.close()
            raise

    def close(self):
        if self.handle:
            self.kernel.CloseHandle(self.handle)
            self.handle = None


def prepare_catalog(source, target, model, identity):
    """Copy only the selected manifest; never modify the user's model store."""
    if model not in MODELS:
        raise ValueError("Unsupported subtitle model")
    name, tag = model.split(":")
    source, target = Path(source).resolve(), Path(target).resolve()
    candidates = [
        source / kind / host / "library" / name / tag
        for kind in ("manifests-v2", "manifests")
        for host in ("ollama.com", "registry.ollama.ai")
    ]
    manifest = next((p for p in candidates if p.is_file()), None)
    if manifest is None or manifest.stat().st_size > 65536:
        raise ValueError("Subtitle model manifest unavailable")
    payload = manifest.read_bytes()
    if hashlib.sha256(payload).hexdigest() != identity:
        raise ModelIdentityError("Subtitle model manifest identity differs")
    value = json.loads(payload)
    parts = [value["config"], *value["layers"]]
    for part in parts:
        digest = part.get("digest", "")
        if not re.fullmatch(r"sha256:[0-9a-f]{64}", digest):
            raise ModelIdentityError("Invalid model blob identity")
        filename = digest.replace(":", "-")
        blob = source / "blobs" / filename
        if blob.is_symlink() or blob.stat().st_size != part["size"]:
            raise ModelIdentityError("Model blob size differs")
        destination = target / "blobs" / filename
        destination.parent.mkdir(parents=True, exist_ok=True)
        if destination.exists():
            if not os.path.samefile(blob, destination):
                raise ModelIdentityError(
                    "Private model blob is not the verified immutable source"
                )
        else:
            os.link(blob, destination)
    destination = target / manifest.relative_to(source)
    destination.parent.mkdir(parents=True, exist_ok=True)
    temporary = destination.with_name(destination.name + f".{os.getpid()}.tmp")
    temporary.write_bytes(payload)
    temporary.replace(destination)
    return target


class ModelRuntime(ABC):
    @abstractmethod
    def open(self, model, identity, cancelled):
        """Return an owned endpoint or conservatively use the shared service."""

    @abstractmethod
    def close(self):
        """Release only owned, idle resources."""

    @abstractmethod
    def request_scope(self):
        """Protect a complete translation phase from concurrent release."""


class ScopedOllamaRuntime(ModelRuntime):
    def __init__(
        self,
        root,
        events,
        *,
        binary=None,
        source=None,
        session=None,
        parallel=None,
        flash_attention=None,
    ):
        if parallel not in (None, 1, 2, 4):
            raise ValueError("Unsupported private Ollama parallelism")
        self.parallel = parallel
        if flash_attention is not None and not isinstance(flash_attention, bool):
            raise ValueError("Invalid private flash attention setting")
        self.flash_attention = flash_attention
        self.root, self.events = Path(root), events
        self.binary = (
            binary
            or os.environ.get("NYXIA_SUBTITLE_OLLAMA_BINARY")
            or os.environ.get("NASSAV_SUBTITLE_OLLAMA_BINARY")
            or shutil.which("ollama")
        )
        self.source = (
            source
            or os.environ.get("NYXIA_SUBTITLE_OLLAMA_MODELS")
            or os.environ.get("NASSAV_SUBTITLE_OLLAMA_MODELS")
            or os.environ.get("OLLAMA_MODELS")
            or Path.home() / ".ollama/models"
        )
        self.session = session or requests.Session()
        self.owns_session = session is None
        self.session.trust_env = False
        self.process = self.job = self.log = None
        self.endpoint = None
        self.model = None
        self.active = 0
        self.mutex = threading.RLock()

    def open(self, model, identity, cancelled):
        if self.endpoint:
            if self.model != model:
                raise ValueError("Owned model session cannot change models")
            return self.endpoint
        began = time.monotonic()
        try:
            if not self.binary or os.name != "nt":
                raise ValueError("Owned Ollama executable unavailable")
            # A resident shared model has no reliable subtitle ownership evidence.
            shared = self.session.get(SHARED_ENDPOINT + "/api/ps", timeout=5)
            shared.raise_for_status()
            if shared.json().get("models"):
                self.events.append(
                    {
                        "phase": "model_runtime",
                        "owned": False,
                        "reason": "Shared models are resident; lifecycle remains unmanaged",
                    }
                )
                return SHARED_ENDPOINT
            catalog = prepare_catalog(
                self.source, self.root / "models", model, identity
            )
            with socket.socket() as reservation:
                reservation.bind(("127.0.0.1", 0))
                port = reservation.getsockname()[1]
            env = dict(
                os.environ,
                OLLAMA_HOST=f"127.0.0.1:{port}",
                OLLAMA_MODELS=str(catalog),
                OLLAMA_NOPRUNE="true",
                OLLAMA_NO_CLOUD="1",
            )
            if self.parallel is not None:
                env["OLLAMA_NUM_PARALLEL"] = str(self.parallel)
            if self.flash_attention is not None:
                env["OLLAMA_FLASH_ATTENTION"] = (
                    "true" if self.flash_attention else "false"
                )
            self.root.mkdir(parents=True, exist_ok=True)
            self.log = (self.root / f"server-{os.getpid()}.log").open("ab")
            self.process = subprocess.Popen(
                [self.binary, "serve"],
                env=env,
                stdout=self.log,
                stderr=self.log,
                creationflags=subprocess.CREATE_NO_WINDOW,
            )
            self.job = OwnedJob(self.process)
            endpoint = f"http://127.0.0.1:{port}"
            while True:
                if cancelled():
                    raise InterruptedError("Subtitle model startup cancelled")
                if self.process.poll() is not None:
                    raise RuntimeError("Owned Ollama exited during startup")
                try:
                    response = self.session.get(endpoint + "/api/tags", timeout=1)
                    response.raise_for_status()
                    models = response.json().get("models", [])
                    if not any(
                        m.get("name") == model and m.get("digest") == identity
                        for m in models
                    ):
                        raise ModelIdentityError("Owned Ollama model identity differs")
                    if listener_pid(port) != self.process.pid:
                        raise RuntimeError("Private listener ownership differs")
                    break
                except (requests.ConnectionError, requests.Timeout):
                    if time.monotonic() - began > 20:
                        raise TimeoutError("Owned Ollama startup timed out")
                    time.sleep(0.1)
            self.endpoint, self.model = endpoint, model
            self.events.append(
                {
                    "phase": "model_runtime",
                    "owned": True,
                    "startup_seconds": round(time.monotonic() - began, 3),
                    "model": model,
                }
            )
            return endpoint
        except BaseException as exc:
            self._stop()
            if isinstance(
                exc,
                (ModelIdentityError, InterruptedError, KeyboardInterrupt, SystemExit),
            ):
                raise
            LOG.warning(
                "Owned subtitle runtime unavailable; shared models remain unmanaged",
                exc_info=True,
            )
            self.events.append(
                {
                    "phase": "model_runtime",
                    "owned": False,
                    "reason": "Owned runtime unavailable; shared endpoint lifecycle unchanged",
                }
            )
            return SHARED_ENDPOINT

    @contextmanager
    def request_scope(self):
        with self.mutex:
            if self.process and not self._owns_listener():
                raise RuntimeError("Private model server ownership lost")
            self.active += 1
        try:
            yield
        finally:
            with self.mutex:
                self.active -= 1

    def _owns_listener(self):
        if not self.process or self.process.poll() is not None or not self.endpoint:
            return False
        try:
            return (
                listener_pid(int(self.endpoint.rsplit(":", 1)[1])) == self.process.pid
            )
        except OSError:
            return False

    def _stop(self):
        if self.job:
            self.job.close()
            self.job = None
        elif self.process and self.process.poll() is None:
            self.process.terminate()
        if self.process:
            self.process.wait(timeout=10)
            self.process = None
        if self.log:
            self.log.close()
            self.log = None
        self.endpoint = None
        if self.owns_session:
            self.session.close()

    def close(self):
        with self.mutex:
            if self.active:
                raise RuntimeError(
                    "Cannot release a model while subtitle requests are active"
                )
            if not self.process:
                return
            assert self.endpoint is not None
            began = time.monotonic()
            unloaded = False
            try:
                if not self._owns_listener():
                    raise requests.ConnectionError("Private listener ownership lost")
                response = self.session.post(
                    self.endpoint + "/api/generate",
                    json={"model": self.model, "keep_alive": 0, "stream": False},
                    timeout=10,
                )
                response.raise_for_status()
                until = time.monotonic() + 5
                while time.monotonic() < until:
                    response = self.session.get(self.endpoint + "/api/ps", timeout=1)
                    response.raise_for_status()
                    if not response.json().get("models"):
                        unloaded = True
                        break
                    time.sleep(0.1)
            except requests.RequestException:
                LOG.warning("Owned model unload receipt unavailable", exc_info=True)
            finally:
                self._stop()
            self.events.append(
                {
                    "phase": "model_release",
                    "owned": True,
                    "unload_confirmed": unloaded,
                    "process_released": True,
                    "release_seconds": round(time.monotonic() - began, 3),
                }
            )

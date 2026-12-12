"""Phase 4A ownership, immutable catalog, cancellation and whole-phase release.

Run: uv run pytest tests/test_subtitle_model_runtime.py -q
No models, GPU or real shared Ollama calls.
"""

from contextlib import contextmanager
import hashlib
import json
from types import SimpleNamespace

import pytest

from nassav.subtitles import model_runtime
from nassav.subtitles.asr_backend import ASRBackend

MODEL = "nassav-hymt3:7b-q4"


@pytest.mark.parametrize("parallel", [0, 3, -1, 8])
def test_private_parallel_setting_is_bounded(tmp_path, parallel):
    with pytest.raises(ValueError, match="parallelism"):
        model_runtime.ScopedOllamaRuntime(tmp_path, [], parallel=parallel)


def test_private_flash_setting_rejects_non_boolean(tmp_path):
    with pytest.raises(ValueError, match="flash attention"):
        model_runtime.ScopedOllamaRuntime(tmp_path, [], flash_attention="true")


@pytest.fixture
def catalog(tmp_path):
    root = tmp_path / "source"
    blob = b"immutable-weights"
    sha = hashlib.sha256(blob).hexdigest()
    path = root / "blobs" / ("sha256-" + sha)
    path.parent.mkdir(parents=True)
    path.write_bytes(blob)
    payload = json.dumps(
        {"config": {"digest": "sha256:" + sha, "size": len(blob)}, "layers": []}
    ).encode()
    manifest = root / "manifests-v2/ollama.com/library/nassav-hymt3/7b-q4"
    manifest.parent.mkdir(parents=True)
    manifest.write_bytes(payload)
    return root, hashlib.sha256(payload).hexdigest(), path, manifest


def test_private_catalog_only_links_verified_blobs_and_copies_manifest(
    catalog, tmp_path
):
    source, identity, blob, manifest = catalog
    target = tmp_path / "private"
    model_runtime.prepare_catalog(source, target, MODEL, identity)
    import os

    assert os.path.samefile(blob, target / "blobs" / blob.name)
    assert (target / manifest.relative_to(source)).read_bytes() == manifest.read_bytes()
    assert not os.path.samefile(manifest, target / manifest.relative_to(source))


def test_changed_model_identity_is_rejected_before_linking(catalog, tmp_path):
    source, _, _, _ = catalog
    with pytest.raises(ValueError, match="identity differs"):
        model_runtime.prepare_catalog(source, tmp_path / "private", MODEL, "old")
    assert not (tmp_path / "private").exists()


def test_unexpected_private_blob_is_not_overwritten(catalog, tmp_path):
    source, identity, blob, _ = catalog
    target = tmp_path / "private"
    (target / "blobs").mkdir(parents=True)
    (target / "blobs" / blob.name).write_bytes(blob.read_bytes())
    with pytest.raises(ValueError, match="immutable source"):
        model_runtime.prepare_catalog(source, target, MODEL, identity)


class Response:
    def __init__(self, data):
        self.data = data

    def json(self):
        return self.data

    def raise_for_status(self):
        pass


def test_foreign_shared_models_never_receive_unload(tmp_path, monkeypatch):
    calls = []
    session = SimpleNamespace(
        trust_env=True,
        get=lambda url, **kw: (
            calls.append(url),
            Response({"models": [{"name": MODEL}]}),
        )[1],
    )
    runtime = model_runtime.ScopedOllamaRuntime(
        tmp_path, [], binary="ollama", session=session
    )
    monkeypatch.setattr(model_runtime.os, "name", "nt")
    assert (
        runtime.open(MODEL, "identity", lambda: False) == model_runtime.SHARED_ENDPOINT
    )
    runtime.close()
    assert calls == [model_runtime.SHARED_ENDPOINT + "/api/ps"]


def test_active_request_prevents_model_release(tmp_path):
    runtime = model_runtime.ScopedOllamaRuntime(tmp_path, [])
    with runtime.request_scope():
        with pytest.raises(RuntimeError, match="requests are active"):
            runtime.close()
    runtime.close()


def test_replaced_listener_never_receives_unload(tmp_path, monkeypatch):
    calls = []
    events = []
    runtime = model_runtime.ScopedOllamaRuntime(
        tmp_path,
        events,
        session=SimpleNamespace(trust_env=False, post=lambda *a, **kw: calls.append(a)),
    )
    runtime.endpoint = "http://127.0.0.1:12345"
    runtime.process = SimpleNamespace(pid=12, poll=lambda: None)
    monkeypatch.setattr(model_runtime, "listener_pid", lambda port: 99)

    def stop():
        calls.append("stop-own-process")
        runtime.process = None

    monkeypatch.setattr(runtime, "_stop", stop)
    with pytest.raises(RuntimeError, match="ownership lost"):
        with runtime.request_scope():
            pass
    runtime.close()
    assert calls == ["stop-own-process"]
    assert events[-1]["unload_confirmed"] is False


def test_identity_failure_cannot_fall_back_to_different_shared_model(
    tmp_path, monkeypatch
):
    runtime = model_runtime.ScopedOllamaRuntime(
        tmp_path,
        [],
        binary="ollama",
        session=SimpleNamespace(
            trust_env=False, get=lambda *a, **kw: Response({"models": []})
        ),
    )

    def reject(*args):
        raise model_runtime.ModelIdentityError("changed identity")

    monkeypatch.setattr(model_runtime, "prepare_catalog", reject)
    with pytest.raises(model_runtime.ModelIdentityError, match="changed identity"):
        runtime.open(MODEL, "identity", lambda: False)


@pytest.fixture
def phase(tmp_path, monkeypatch):
    monkeypatch.setenv("NASSAV_SUBTITLE_GPU_LOCK_DIR", str(tmp_path / "lock"))
    events = []

    class Runtime:
        def __init__(self, root, receipt):
            self.receipt = receipt

        def open(self, model, identity, cancelled):
            if cancelled():
                raise InterruptedError()
            events.append("open")
            return "http://127.0.0.1:12345"

        @contextmanager
        def request_scope(self):
            events.append("request")
            yield

        def close(self):
            events.append("close")

    monkeypatch.setattr(model_runtime, "ScopedOllamaRuntime", Runtime)
    provider = SimpleNamespace(
        model=MODEL, identity="same-weights", endpoint=model_runtime.SHARED_ENDPOINT
    )
    engine = SimpleNamespace(
        _nassav_translation_provider=provider, translate_cues=lambda: provider.endpoint
    )
    return engine, events


def test_dynamic_reuses_model_for_two_whole_tracks_then_releases(tmp_path, phase):
    engine, events = phase
    backend = ASRBackend(tmp_path, "cpu", lifecycle="dynamic")
    backend.guard_translation(engine, lambda: False, expected_calls=2)
    assert engine.translate_cues().endswith(":12345")
    assert events == ["open", "request"]
    engine.translate_cues()
    assert events == ["open", "request", "request", "close"]
    assert engine._nassav_translation_provider.endpoint == model_runtime.SHARED_ENDPOINT


def test_release_strategy_restarts_only_between_complete_tracks(tmp_path, phase):
    engine, events = phase
    backend = ASRBackend(tmp_path, "cpu", lifecycle="release")
    backend.guard_translation(engine, lambda: False, expected_calls=2)
    engine.translate_cues()
    engine.translate_cues()
    assert events == ["open", "request", "close", "open", "request", "close"]


def test_unused_cached_track_is_closed_at_phase_finish(tmp_path, phase):
    engine, events = phase
    backend = ASRBackend(tmp_path, "cpu")
    backend.guard_translation(engine, lambda: False, expected_calls=2)
    engine.translate_cues()
    backend.finish_translation()
    backend.finish_translation()
    assert events.count("close") == 1


def test_cancellation_releases_phase_and_does_not_retry_shared(tmp_path, phase):
    engine, events = phase
    backend = ASRBackend(tmp_path, "cpu")
    backend.guard_translation(engine, lambda: True)
    with pytest.raises(InterruptedError):
        engine.translate_cues()
    assert not events

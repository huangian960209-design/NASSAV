"""Runner-local asset reuse preserves full checksums, mutation checks and cancellation."""

import hashlib
import os
from types import SimpleNamespace

import pytest

from nassav.subtitles.assets import install_asset_digests


def test_full_checksum_shared_with_native_verifier_and_identity_mutation(tmp_path):
    path = tmp_path / "model.bin"
    path.write_bytes(b"first")
    calls = []

    def compute(path, check):
        calls.append(path)
        return hashlib.sha256(open(path, "rb").read()).hexdigest()

    engine = SimpleNamespace(_sha256=compute, _check_cancel=lambda check: None)
    cache = install_asset_digests(engine)
    assert engine._sha256(str(path)) == hashlib.sha256(b"first").hexdigest()
    assert cache.digest(path) == engine._sha256(str(path))
    assert len(calls) == 1
    stat = path.stat()
    replacement = path.with_suffix(".new")
    replacement.write_bytes(b"other")
    os.utime(replacement, ns=(stat.st_atime_ns, stat.st_mtime_ns))
    os.replace(replacement, path)
    assert cache.digest(path) == hashlib.sha256(b"other").hexdigest()
    assert len(calls) == 2
    assert len(cache.values) == 1


def test_changed_during_read_is_never_cached(tmp_path):
    path = tmp_path / "model.bin"
    path.write_bytes(b"first")

    def compute(path, check):
        with open(path, "ab") as stream:
            stream.write(b"changed")
        return "untrusted"

    engine = SimpleNamespace(_sha256=compute, _check_cancel=lambda check: None)
    cache = install_asset_digests(engine)
    with pytest.raises(ValueError, match="changed during"):
        cache.digest(path)
    assert not cache.values


def test_cache_hit_still_honors_cancellation(tmp_path):
    path = tmp_path / "model.bin"
    path.write_bytes(b"model")

    def check(cancelled):
        if cancelled and cancelled():
            raise InterruptedError()

    engine = SimpleNamespace(_check_cancel=check)
    cache = install_asset_digests(engine)
    cache.digest(path)
    with pytest.raises(InterruptedError):
        cache.digest(path, lambda: True)
    assert install_asset_digests(engine) is cache

"""Runner-local immutable asset digests shared by the pinned ASR validators."""

from abc import ABC, abstractmethod
import hashlib
import os
from pathlib import Path
import time


class AssetDigests(ABC):
    @abstractmethod
    def digest(self, path, cancelled=None):
        """Return a full SHA-256, reusing only an unchanged file identity."""

    @abstractmethod
    def report(self):
        """Return checksum counts without private asset paths."""


class VerifiedAssetDigests(AssetDigests):
    def __init__(self, engine):
        self.engine = engine
        self.original = getattr(engine, "_sha256", None)
        self.values = {}
        self.hits = 0
        self.hashes = 0
        self.bytes = 0
        self.hash_seconds = 0.0

    def report(self):
        return {
            "full_hashes": self.hashes,
            "cache_hits": self.hits,
            "bytes_hashed": self.bytes,
            "hash_seconds": round(self.hash_seconds, 6),
        }

    @staticmethod
    def identity(path):
        value = Path(path).stat()
        return (
            value.st_dev,
            value.st_ino,
            value.st_size,
            value.st_mtime_ns,
            value.st_ctime_ns,
        )

    def digest(self, path, cancelled=None):
        self.engine._check_cancel(cancelled)
        canonical = os.path.normcase(os.path.abspath(path))
        before = self.identity(canonical)
        key = (canonical, before)
        if key in self.values:
            self.hits += 1
            return self.values[key]
        began = time.perf_counter()
        if self.original:
            digest = self.original(canonical, cancelled)
        else:
            with open(canonical, "rb") as stream:
                digest = hashlib.file_digest(stream, "sha256").hexdigest()
        self.hash_seconds += time.perf_counter() - began
        self.engine._check_cancel(cancelled)
        if self.identity(canonical) != before:
            raise ValueError("ASR asset changed during checksum verification")
        # Drop stale identities, rather than retaining an unbounded mutation history.
        self.values = {k: v for k, v in self.values.items() if k[0] != canonical}
        self.values[key] = digest
        self.hashes += 1
        self.bytes += before[2]
        return digest


def install_asset_digests(engine):
    if not getattr(engine, "_nassav_asset_digests", None):
        cache = VerifiedAssetDigests(engine)
        engine._nassav_asset_digests = cache
        engine._sha256 = cache.digest
    return engine._nassav_asset_digests

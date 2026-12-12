"""Bounded diagnostic concurrency, ordering and cancellation; no real models.

Run: uv run pytest tests/test_subtitle_translation_benchmark.py -q
"""

import importlib.util
from pathlib import Path
import threading
import time

import pytest


@pytest.fixture
def benchmark(monkeypatch):
    scripts = Path(__file__).resolve().parents[1] / "scripts"
    monkeypatch.syspath_prepend(str(scripts))
    spec = importlib.util.spec_from_file_location(
        "translation_probe", scripts / "benchmark_subtitle_translation.py"
    )
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def test_bounded_workers_preserve_source_indices(benchmark):
    barrier = threading.Barrier(2)
    lock = threading.Lock()
    state = [0, 0]

    def worker(index, cancelled):
        with lock:
            state[0] += 1
            state[1] = max(state)
        try:
            barrier.wait(timeout=2)
            return f"cue-{index}"
        finally:
            with lock:
                state[0] -= 1

    assert benchmark.bounded(4, 2, worker) == [f"cue-{i}" for i in range(4)]
    assert state == [0, 2]


def test_request_stage_does_not_assume_cache_misses_alternate(benchmark):
    assert (
        benchmark.probe.translation_stage(
            "Translate the Japanese Source Text into English."
        )
        == "refine"
    )
    assert (
        benchmark.probe.translation_stage("[Background Information]\n...")
        == "translation"
    )


def test_failure_drains_running_requests_before_return(benchmark):
    barrier = threading.Barrier(2)
    closed = threading.Event()

    def worker(index, cancelled):
        barrier.wait(timeout=2)
        if index == 0:
            raise ValueError("inference failed")
        try:
            deadline = time.monotonic() + 2
            while not cancelled():
                assert time.monotonic() < deadline
                closed.wait(0.01)
        finally:
            closed.set()

    with pytest.raises(ValueError, match="inference failed"):
        benchmark.bounded(4, 2, worker)
    assert closed.is_set()


def test_batch_validation_rejects_missing_duplicate_extra_or_wrong_language(
    monkeypatch,
):
    scripts = Path(__file__).resolve().parents[1] / "scripts"
    monkeypatch.syspath_prepend(str(scripts))
    spec = importlib.util.spec_from_file_location(
        "batch_probe", scripts / "experiment_subtitle_translation.py"
    )
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    assert module.strict_batch_output(
        '[{"id":"B","text":"乙"},{"id":"A","text":"甲"}]', ["A", "B"]
    ) == {"B": "乙", "A": "甲"}
    for response in (
        "[]",
        '[{"id":"A","text":"甲"},{"id":"A","text":"乙"}]',
        '[{"id":"A","text":"甲"},{"id":"C","text":"乙"}]',
        '[{"id":"A","text":"こんにちは"},{"id":"B","text":"乙"}]',
    ):
        with pytest.raises(ValueError):
            module.strict_batch_output(response, ["A", "B"])

"""Nested timing math, failure persistence and factual ASR stage labels."""

import json
from types import SimpleNamespace

from nassav.subtitles.diagnostics import ASRPerformance, install_asr_performance
from nassav.subtitles.engine import failure_asr_report


def test_nested_times_have_exclusive_accounting_even_on_error():
    ticks = iter((0, 1, 3, 5))
    recorder = ASRPerformance(clock=lambda: next(ticks))
    with recorder.measure("outer"):
        with recorder.measure("inner"):
            pass
    report = recorder.report()["stages"]
    assert report["outer"]["inclusive_seconds"] == 5
    assert report["outer"]["exclusive_seconds"] == 3
    assert report["inner"]["exclusive_seconds"] == 2


def test_native_receipt_counts_callbacks_and_load_without_media_paths(
    tmp_path, monkeypatch
):
    from nassav.subtitles import checkpoints
    from nassav.subtitles import recognition_recovery

    for owner, name in (
        (checkpoints, "read_json"),
        (recognition_recovery, "read_json"),
        (checkpoints, "checksum"),
        (checkpoints.VerifiedWindowStore, "save"),
        (checkpoints.VerifiedWindowStore, "load"),
    ):
        monkeypatch.setattr(owner, name, getattr(owner, name))
    log = tmp_path / "native.log"
    log.write_text(
        "using CUDA0 backend\nwhisper_print_timings: load time = 123.00 ms\n"
    )

    def process(command, log_path, **kwargs):
        kwargs["heartbeat_callback"]()

    engine = SimpleNamespace(_run_process=process)
    backend = SimpleNamespace()
    recorder = install_asr_performance(engine, backend)
    engine._run_process(["whisper-cli.exe", "-f", "island-00000.wav"], log)
    report = recorder.report()
    assert report["counts"] == {"heartbeat_calls": 1, "native_processes": 1}
    assert report["native"][0]["cuda_confirmed"]
    assert report["native"][0]["internal_ms"]["load"] == 123
    assert str(tmp_path) not in json.dumps(report)


def test_failure_receipt_is_bounded_and_optional(tmp_path):
    path = tmp_path / "asr-diagnostics.json"
    assert failure_asr_report(tmp_path) == {}
    path.write_text('{"requested":"cuda","events":[],"performance":{"version":1}}')
    assert failure_asr_report(tmp_path)["asr"]["performance"]["version"] == 1
    path.write_text("[]")
    assert failure_asr_report(tmp_path) == {}
    path.write_bytes(b"x" * (2 * 1024 * 1024 + 1))
    assert failure_asr_report(tmp_path) == {}


def test_progress_records_only_real_publications_and_bounds_history():
    recorder = ASRPerformance()
    recorder.progress("asr_loading", None, False)
    assert not recorder.report()["progress_transitions"]
    recorder.progress("asr_vad", None, True)
    recorder.progress("asr_vad", None, True)
    recorder.progress("transcribe_ja", 12, True)
    assert [s["stage"] for s in recorder.report()["progress_transitions"]] == [
        "asr_vad",
        "transcribe_ja",
    ]
    for i in range(200):
        recorder.progress(str(i), None, True)
    assert len(recorder.report()["progress_transitions"]) == 128

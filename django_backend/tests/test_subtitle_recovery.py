"""Bounded retry, checkpoint identity, strict validation and cancellation."""

import json
from pathlib import Path
from types import SimpleNamespace

import pytest

from nassav.subtitles.recognition_recovery import install_whisper_batch_recovery


class Invalid(ValueError):
    pass


@pytest.fixture
def native(tmp_path):
    model, exe = tmp_path / "model.bin", tmp_path / "whisper.exe"
    model.write_bytes(b"model")
    exe.write_bytes(b"exe")
    for i in range(2):
        (tmp_path / f"island-{i:05d}.wav").write_bytes(f"audio-{i}".encode())
    calls = []

    def parse(payload, island, duration):
        if payload.get("invalid"):
            raise Invalid("Speech recognition runtime returned invalid timing")
        return []

    engine = SimpleNamespace(
        _parse_whisper_cli_payload=parse,
        _whisper_cli_batch_args=lambda *a, **kw: ["whisper", "-ojf"],
        _validate_pcm16_wav=lambda path: (80000, 5.0),
        _check_cancel=lambda cancelled: (
            (_ for _ in ()).throw(InterruptedError())
            if cancelled and cancelled()
            else None
        ),
        _atomic_write_text=lambda path, text: Path(path).write_text(
            text, encoding="utf-8"
        ),
        SpeechIsland=lambda start, end: SimpleNamespace(start=start, end=end),
        SubtitleError=Invalid,
        MAX_WHISPER_SEGMENTS_PER_ISLAND=100,
        MAX_WHISPER_TEXT_CHARS=1000,
    )

    def batch(exe, model, work_dir, names, index, cancelled, **kwargs):
        command = engine._whisper_cli_batch_args()
        calls.append((names, command))
        return [
            {"invalid": name.endswith("00001.wav") and "-ml" not in command}
            for name in names
        ]

    engine._run_whisper_cli_batch = batch
    install_whisper_batch_recovery(engine, tmp_path / "cache")
    return engine, str(exe), str(model), calls


def invoke(native, tmp_path, **kwargs):
    engine, exe, model, _ = native
    return engine._run_whisper_cli_batch(
        exe,
        model,
        str(tmp_path),
        ["island-00000.wav", "island-00001.wav"],
        0,
        kwargs.pop("cancelled", None),
        **kwargs,
    )


def test_cuda_checkpoint_identity_does_not_reuse_cpu_payload(native, tmp_path):
    invoke(native, tmp_path)
    engine, _, _, calls = native
    calls.clear()
    engine._nassav_asr_identity = {"ggml-cuda.dll": "validated-digest"}
    invoke(native, tmp_path)
    assert calls, "CUDA must infer instead of presenting CPU checkpoint as GPU work"
    calls.clear()
    receipts = []
    engine._nassav_cached_asr = receipts.append
    invoke(native, tmp_path)
    assert not calls
    assert len(receipts) == 2


def test_rejected_device_receipt_does_not_leave_cache_marked_complete(native, tmp_path):
    invoke(native, tmp_path)
    engine, _, _, calls = native
    calls.clear()

    def reject(payload):
        raise Invalid("forced CUDA rejected CPU fallback receipt")

    engine._nassav_cached_asr = reject
    invoke(native, tmp_path)
    assert calls[0][0] == ["island-00000.wav", "island-00001.wav"]


def test_auto_can_reuse_verified_legacy_cpu_windows_without_claiming_gpu(
    native, tmp_path
):
    expected = invoke(native, tmp_path)
    engine, _, _, calls = native
    calls.clear()
    receipts = []
    engine._nassav_asr_identity = {"ggml-cuda.dll": "validated-digest"}
    engine._nassav_reuse_cpu_cache = True
    engine._nassav_cached_asr = receipts.append
    assert invoke(native, tmp_path) == expected
    assert not calls
    assert len(receipts) == 2


def test_only_invalid_window_retried_with_same_model_and_native_segmentation(
    native, tmp_path
):
    result = invoke(native, tmp_path)
    calls = native[-1]
    assert len(result) == 2
    assert calls[0][0] == ["island-00000.wav", "island-00001.wav"]
    assert calls[1][0] == ["island-00001.wav"]
    assert calls[1][1][-3:] == ["-ml", "80", "-sow"]
    assert "-ml" not in native[0]._whisper_cli_batch_args()


def test_verified_checkpoints_skip_inference_and_audio_changes_invalidate(
    native, tmp_path
):
    first = invoke(native, tmp_path)
    native[-1].clear()
    assert invoke(native, tmp_path) == first
    assert not native[-1]
    (tmp_path / "island-00000.wav").write_bytes(b"changed audio")
    invoke(native, tmp_path)
    assert native[-1][0][0] == ["island-00000.wav"]


def test_retry_still_invalid_is_rejected_and_good_windows_survive(native, tmp_path):
    # Corrupt retry command handling so the native output remains invalid.
    native[0]._whisper_cli_batch_args = lambda: ["whisper", "-ojf"]
    with pytest.raises(Invalid):
        invoke(native, tmp_path)
    assert len(list((tmp_path / "cache" / "recognition-windows").glob("*.json"))) == 1


def test_corrupt_cache_is_revalidated_and_recomputed(native, tmp_path):
    invoke(native, tmp_path)
    for path in (tmp_path / "cache" / "recognition-windows").glob("*.json"):
        path.write_text(json.dumps({"invalid": True}), encoding="utf-8")
    native[-1].clear()
    invoke(native, tmp_path)
    assert len(native[-1]) == 2


def test_cancellation_prevents_inference(native, tmp_path):
    with pytest.raises(InterruptedError):
        invoke(native, tmp_path, cancelled=lambda: True)
    assert not native[-1]


def test_published_window_cannot_be_replaced_by_changed_batch_result(native, tmp_path):
    engine = SimpleNamespace(**vars(native[0]))
    engine._nassav_native_receipt = lambda *a: {"device": "cpu"}
    engine._whisper_cli_batch_args = lambda exe, model, names: [exe, "-f", names[0]]

    def process(command, log, *a, **kw):
        (tmp_path / "island-00000.wav.json").write_text(
            '{"invalid":false}', encoding="utf-8"
        )
        kw["heartbeat_callback"]()

    engine._run_process = process

    def batch(exe, model, work, names, index, cancel, **kwargs):
        engine._run_process(
            engine._whisper_cli_batch_args(exe, model, names),
            str(tmp_path / "batch.log"),
            cwd=work,
        )
        return [{"invalid": True}]

    engine._run_whisper_cli_batch = batch
    install_whisper_batch_recovery(engine, tmp_path / "immutable-cache")
    with pytest.raises(Invalid, match="changed after checkpoint"):
        engine._run_whisper_cli_batch(
            native[1], native[2], str(tmp_path), ["island-00000.wav"], 0, None
        )
    retained = list((tmp_path / "immutable-cache/recognition-windows").glob("*.json"))
    assert len(retained) == 1
    assert json.loads(retained[0].read_text())["invalid"] is False


def test_resume_counts_verified_windows_before_new_inference(native, tmp_path):
    invoke(native, tmp_path)
    (tmp_path / "island-00000.wav").write_bytes(b"new")
    progress = []
    invoke(
        native,
        tmp_path,
        progress_callback=lambda stage, value: progress.append((stage, value)),
        total_windows=2,
    )
    assert progress[0] == ("transcribe_ja", 50)
    assert progress[-1] == ("transcribe_ja", 99)


def test_mid_batch_cancel_saves_only_complete_valid_windows_and_resumes_pending(
    native, tmp_path
):
    old, exe, model, _ = native
    engine = SimpleNamespace(**vars(old))
    events, calls, cancelled = [], [], [True]
    engine._nassav_checkpoint_events = events
    engine._nassav_native_receipt = lambda *a: {"device": "cpu"}
    engine._whisper_cli_batch_args = lambda exe, model, names: [
        exe,
        "-m",
        model,
        *[v for n in names for v in ("-f", n)],
        "-ng",
    ]

    def process(command, log, *args, **kwargs):
        names = [command[i + 1] for i, v in enumerate(command[:-1]) if v == "-f"]
        calls.append(names)
        for index, name in enumerate(names):
            path = tmp_path / (name + ".json")
            if cancelled[0] and index == 1:
                path.write_text('{"invalid":', encoding="utf-8")
            else:
                path.write_text('{"invalid": false}', encoding="utf-8")
        kwargs["heartbeat_callback"]()
        if cancelled[0]:
            assert (
                len(list((tmp_path / "incremental/recognition-windows").glob("*.json")))
                == 1
            )
            raise InterruptedError("cancelled midway")

    engine._run_process = process

    def batch(exe, model, work, names, index, cancel, **kwargs):
        engine._run_process(
            engine._whisper_cli_batch_args(exe, model, names),
            str(tmp_path / "batch.log"),
            cancel,
            cwd=work,
        )
        return [
            json.loads((tmp_path / (name + ".json")).read_text(encoding="utf-8"))
            for name in names
        ]

    engine._run_whisper_cli_batch = batch
    install_whisper_batch_recovery(engine, tmp_path / "incremental")
    case = (engine, exe, model, calls)
    with pytest.raises(InterruptedError):
        invoke(case, tmp_path)
    assert any(e.get("incremental") for e in events)
    cancelled[0] = False
    calls.clear()
    assert len(invoke(case, tmp_path)) == 2
    assert calls == [["island-00001.wav"]]
    assert events[-1]["phase"] == "checkpoint_save"

"""Complete-file evidence and checksum/atomic checkpoint publication.

Run: uv run pytest tests/test_subtitle_checkpoints.py -q
"""

import json
import os

import pytest

from nassav.subtitles.checkpoints import VerifiedWindowStore, read_json


def test_complete_json_held_by_writer_is_not_an_incremental_result(tmp_path):
    path = tmp_path / "window.json"
    with path.open("wb") as writer:
        writer.write(b'{"transcription": []}')
        writer.flush()
        with pytest.raises(OSError):
            read_json(path, running=True)
    if os.name == "nt":
        assert read_json(path, running=True) == {"transcription": []}


def test_partial_json_and_non_finite_json_are_rejected(tmp_path):
    path = tmp_path / "window.json"
    for value in ('{"transcription": [', '{"transcription": [], "bad": NaN}'):
        path.write_text(value, encoding="utf-8")
        with pytest.raises(ValueError):
            read_json(path)


def test_checksum_and_key_must_match_before_reuse(tmp_path):
    path = tmp_path / "checkpoint.json"
    store = VerifiedWindowStore(lambda p, text: path.write_text(text, encoding="utf-8"))
    payload = {"transcription": [], "nassav_asr_runtime": {"device": "cpu"}}
    store.save(path, "model-audio-backend", payload)
    assert store.load(path, "model-audio-backend") == payload
    with pytest.raises(ValueError):
        store.load(path, "different-model")
    changed = json.loads(path.read_text(encoding="utf-8"))
    changed["transcription"] = ["changed"]
    path.write_text(json.dumps(changed), encoding="utf-8")
    with pytest.raises(ValueError):
        store.load(path, "model-audio-backend")

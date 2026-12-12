import hashlib

import pytest

from nassav.subtitles.versions import history, location, record


def test_snapshots_are_immutable_idempotent_and_invalid_input_never_publishes(tmp_path):
    source = tmp_path / "sample.srt"
    original = b"1\n00:00:01,000 --> 00:00:02,000\nHello\n"
    source.write_bytes(original)
    first = record("video", tmp_path, {"en": source}, "repair", "external")
    assert first["en"][0]["origin"] == "external"
    assert record("video", tmp_path, {"en": source}, "repair", "external") == first
    source.write_bytes(original.replace(b"Hello", b"World"))
    second = record("video", tmp_path, {"en": source}, "punctuate", "system")
    assert second["en"][-1]["parent_revision"] == 1
    assert (
        location("video", tmp_path) / (hashlib.sha256(original).hexdigest() + ".srt")
    ).read_bytes() == original
    source.write_text("invalid")
    with pytest.raises(ValueError):
        record("video", tmp_path, {"en": source}, "broken", "system")
    assert history("video", tmp_path) == second


def test_restore_creates_new_revision_and_rejects_external_edits(tmp_path, monkeypatch):
    from nassav.subtitles import files, engine
    from nassav.subtitles.versions import restore

    video = tmp_path / "video.mp4"
    source = tmp_path / "video.en.srt"
    monkeypatch.setattr(engine, "configuration", lambda: {"data": tmp_path})
    monkeypatch.setattr(files, "existing_sidecar", lambda *a: source)
    monkeypatch.setattr(files, "sidecar", lambda *a, **kw: source)
    source.write_text("1\n00:00:01,000 --> 00:00:02,000\nFirst\n")
    record(video, tmp_path, {"en": source}, "import", "manual")
    source.write_text("1\n00:00:01,000 --> 00:00:02,000\nSecond\n")
    record(video, tmp_path, {"en": source}, "edit", "manual")
    restored = restore(video, "en", 1, 2)
    assert "First" in source.read_text()
    assert restored["en"][-1]["revision"] == 3
    assert restored["en"][-1]["origin"] == "manual"
    with pytest.raises(ValueError, match="更新"):
        restore(video, "en", 2, 2)
    source.write_text("external")
    with pytest.raises(ValueError, match="外部"):
        restore(video, "en", 2, 3)


def test_interrupted_publication_recovers_old_files_and_index(tmp_path):
    from nassav.subtitles.versions import begin, recover

    old = tmp_path / "old.srt"
    new = tmp_path / "new.srt"
    old.write_bytes(b"original")
    journal = begin("video", tmp_path, [old, new])
    old.write_bytes(b"partial")
    new.write_bytes(b"partial")
    recover("video", tmp_path)
    assert old.read_bytes() == b"original"
    assert not new.exists()
    assert not journal.exists()


def test_only_explicit_operations_accept_exact_recovered_revision(tmp_path):
    from types import SimpleNamespace
    from nassav.subtitles.pipeline import install_accepted_versions, digest

    p = tmp_path / "video.zh-TW.srt"
    p.write_text("saved subtitle")

    def make():
        return SimpleNamespace(
            subtitle_paths=lambda v: {"zh-TW": str(p)},
            _subtitle_track_state=lambda *a, **kw: SimpleNamespace(status="manual"),
            _SubtitleTrackState=lambda status, sha: SimpleNamespace(status=status),
        )

    entry = {"recovery_origin": "external-or-recovered", "accepted_sha256": digest(p)}
    engine = make()
    install_accepted_versions(engine, "video", "generate")
    assert engine._subtitle_track_state("zh-TW", str(p), entry).status == "manual"
    engine = make()
    install_accepted_versions(engine, "video", "regenerate")
    assert engine._subtitle_track_state("zh-TW", str(p), entry).status == "stale"
    assert engine._subtitle_track_state("zh-TW", str(p), {}).status == "manual"
    p.write_text("external edit after repair")
    assert engine._subtitle_track_state("zh-TW", str(p), entry).status == "manual"


def test_delete_history_preserves_active_shared_content_and_monotonic_ids(
    tmp_path, monkeypatch
):
    from nassav.subtitles import engine
    from nassav.subtitles.versions import delete_revision

    monkeypatch.setattr(engine, "configuration", lambda: {"data": tmp_path})
    source = tmp_path / "sample.srt"
    first = b"1\n00:00:01,000 --> 00:00:02,000\nFirst\n"
    second = first.replace(b"First", b"Second")
    source.write_bytes(first)
    record("video", tmp_path, {"en": source, "ja": source}, "import", "manual")
    source.write_bytes(second)
    record("video", tmp_path, {"en": source}, "edit", "manual")
    with pytest.raises(ValueError, match="目前"):
        delete_revision("video", "en", 2, 2)
    with pytest.raises(ValueError, match="更新"):
        delete_revision("video", "en", 1, 1)
    delete_revision("video", "en", 1, 2)
    assert (
        location("video", tmp_path) / (hashlib.sha256(first).hexdigest() + ".srt")
    ).exists()
    assert source.read_bytes() == second
    source.write_bytes(first)
    state = record("video", tmp_path, {"en": source}, "edit", "manual")
    assert state["en"][-1]["revision"] == 3
    delete_revision("video", "en", 2, 3)
    assert not (
        location("video", tmp_path) / (hashlib.sha256(second).hexdigest() + ".srt")
    ).exists()

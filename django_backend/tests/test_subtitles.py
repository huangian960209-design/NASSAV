"""Subtitle API, file safety and durable worker state; no model downloads."""

import uuid
from pathlib import Path
from datetime import timedelta
from unittest.mock import patch

import pytest
from django.utils import timezone
from nassav.models import XVideo
from nassav.subtitle_models import SubtitleJob
from nassav.subtitles import service
from nassav.subtitles.engine import SubtitleCancelled, SubtitleEngine
from nassav.subtitles.files import media_path, parse_srt, sidecar, to_vtt

SRT = "1\n00:00:03,250 --> 00:00:04,750\n日本語 <b>字幕</b>\n"


@pytest.fixture
def media(settings, tmp_path, resource_factory):
    settings.SUBTITLE_DIR = None
    settings.VIDEO_DIR = tmp_path
    settings.XVIDEO_DIR = tmp_path
    resource_factory(avid="TEST-001")
    video = tmp_path / "TEST-001.mp4"
    video.write_bytes(b"video")
    return video


@pytest.mark.django_db
def test_playback_list_does_not_probe_models_or_spawn_engine(client, media):
    with (
        patch(
            "nassav.subtitle_views.model_identity",
            side_effect=AssertionError("model probe"),
        ),
        patch(
            "nassav.subtitle_views.UAVEngine.available",
            side_effect=AssertionError("engine probe"),
        ),
    ):
        response = client.get("/nassav/api/subtitles/TEST-001?playback_only=1")
        assert response.status_code == 200
        assert response.json()["data"]["tracks"] == []
        assert response.json()["data"]["job"] is None


@pytest.mark.django_db
def test_import_list_and_vtt(client, media):
    with patch("nassav.subtitle_views.UAVEngine.available", return_value=False):
        response = client.put(
            "/nassav/api/subtitles/test-001",
            {"language": "ja", "srt": SRT},
            content_type="application/json",
        )
        assert response.status_code == 201
        response = client.get("/nassav/api/subtitles/TEST-001")
        assert response.json()["data"]["tracks"][0]["language"] == "ja"
        assert not response.json()["data"]["engine_ready"]
    response = client.get("/nassav/api/subtitles/TEST-001/ja.vtt")
    assert response.status_code == 200
    assert response["Content-Type"].startswith("text/vtt")
    assert response["Cache-Control"] == "private, no-store"
    assert "00:00:03.250 --> 00:00:04.750" in response.content.decode()
    assert "&lt;b&gt;" in response.content.decode()
    assert (
        client.put(
            "/nassav/api/subtitles/TEST-001",
            {"language": "ja", "srt": SRT.replace("日本語", "CHANGED")},
            content_type="application/json",
        ).status_code
        == 409
    )
    assert sidecar(media, "ja").read_text(encoding="utf-8") == SRT


@pytest.mark.parametrize(
    "text",
    [
        "",
        "garbage",
        "1\n00:00:04,000 --> 00:00:03,000\nx",
        "1\n00:60:00,000 --> 00:61:00,000\nx",
        SRT + "\n2\n00:00:01,000 --> 00:00:02,000\nx",
    ],
)
def test_reject_bad_timing(text):
    with pytest.raises(ValueError):
        parse_srt(text)


def test_preserve_absolute_timing_and_bom():
    assert "03.250" in to_vtt("\ufeff" + SRT.replace("\n", "\r\n"))
    assert "position:50%,center align:center size:78% line:90%,end" in to_vtt(SRT)


@pytest.mark.django_db
def test_paths_and_missing_media(client, media, tmp_path):
    assert media_path("test-001")[0] == "TEST-001"
    assert client.get("/nassav/api/subtitles/TEST-001/invalid.vtt").status_code == 404
    assert client.get("/nassav/api/subtitles/OTHER-001").status_code == 404
    for target in ("..", "x:-1", "x:0", "C:\\secret"):
        with pytest.raises(ValueError):
            media_path(target)
    video = XVideo.objects.create(relative_path="nested/clip.mp4")
    (tmp_path / "nested").mkdir()
    (tmp_path / video.relative_path).write_bytes(b"video")
    assert media_path(f"x:{video.pk}")[1].name == "clip.mp4"
    video.relative_path = "../secret.mp4"
    video.save()
    with pytest.raises(ValueError):
        media_path(f"x:{video.pk}")
    with patch("nassav.subtitles.files.Path.is_symlink", return_value=True):
        with pytest.raises(ValueError):
            sidecar(media, "ja")


@pytest.mark.django_db
def test_authentication(client, media):
    client.logout()
    assert client.get("/nassav/api/subtitles/TEST-001/ja.vtt").status_code in (401, 403)
    assert client.post(
        "/nassav/api/subtitles/TEST-001", {}, content_type="application/json"
    ).status_code in (401, 403)


@pytest.mark.django_db
def test_enqueue_deduplicates_and_broker_failure(
    media, django_capture_on_commit_callbacks
):
    with patch("nassav.subtitle_tasks.generate_subtitles_task.apply_async") as dispatch:
        with django_capture_on_commit_callbacks(execute=True):
            first = service.enqueue("TEST-001", "all", "auto")
            second = service.enqueue("TEST-001", "ja", "fast")
        assert first.attempt == second.attempt
        assert dispatch.call_count == 1
    service.cancel("TEST-001")
    assert SubtitleJob.objects.get().state == "cancelled"
    with patch(
        "nassav.subtitle_tasks.generate_subtitles_task.apply_async",
        side_effect=RuntimeError("offline"),
    ):
        with django_capture_on_commit_callbacks(execute=True):
            retried = service.enqueue("TEST-001", "all", "auto")
    assert retried.attempt != first.attempt
    assert SubtitleJob.objects.get().state == "failed"


class FakeEngine(SubtitleEngine):
    def available(self):
        return True

    def generate(self, video, mode, quality, progress, cancelled):
        assert video.is_file()
        progress("transcribe_ja", 50)
        assert SubtitleJob.objects.get().progress == 50
        return {"no_speech": True}


@pytest.mark.django_db
@pytest.mark.parametrize("manual", [False, True])
def test_reprocessed_storage_mirror_updates_only_unedited_copy(
    media, settings, tmp_path, manual
):
    settings.SUBTITLE_DIR = tmp_path / "subtitle-store"
    source = sidecar(media, "ja", legacy=True)
    destination = sidecar(media, "ja")
    source.write_text(SRT, encoding="utf-8")
    destination.parent.mkdir(parents=True, exist_ok=True)
    old = SRT.replace("日本語", "手動修改") if manual else SRT
    destination.write_text(old, encoding="utf-8")
    updated = SRT.replace("04,750", "04,500")

    class RewriteEngine(FakeEngine):
        def generate(self, *args):
            source.write_text(updated, encoding="utf-8")
            return {"no_speech": False, "timing": {"cues": 1}}

    job = SubtitleJob.objects.create(target="TEST-001")
    service.run(job.target, str(job.attempt), RewriteEngine())
    job.refresh_from_db()
    assert job.state == "done"
    assert job.quality_report["timing"]["cues"] == 1
    assert destination.read_text(encoding="utf-8") == (old if manual else updated)


@pytest.mark.django_db
def test_worker_claim_and_old_delivery(media):
    job = SubtitleJob.objects.create(target="TEST-001")
    service.run(job.target, str(uuid.uuid4()), FakeEngine())
    job.refresh_from_db()
    assert job.state == "queued"
    service.run(job.target, str(job.attempt), FakeEngine())
    job.refresh_from_db()
    assert job.state == "done" and job.no_speech
    service.run(job.target, str(job.attempt), FakeEngine())
    assert SubtitleJob.objects.get().state == "done"


@pytest.mark.django_db
def test_running_cancel_and_stale_retry(media):
    class CancelEngine(FakeEngine):
        def generate(self, video, mode, quality, progress, cancelled):
            service.cancel("TEST-001")
            assert cancelled()
            raise SubtitleCancelled()

    job = SubtitleJob.objects.create(target="TEST-001")
    service.run(job.target, str(job.attempt), CancelEngine())
    assert SubtitleJob.objects.get().state == "cancelled"
    SubtitleJob.objects.filter(pk=job.target).update(
        state="running", updated_at=timezone.now() - timedelta(minutes=11)
    )
    service.recover_stale(job.target)
    assert SubtitleJob.objects.get().state == "failed"


@pytest.mark.django_db
def test_generation_disabled_and_invalid_input(client, media):
    with patch("nassav.subtitle_views.UAVEngine.available", return_value=False):
        assert (
            client.post(
                "/nassav/api/subtitles/TEST-001", {}, content_type="application/json"
            ).status_code
            == 503
        )
    with patch("nassav.subtitle_views.UAVEngine.available", return_value=True):
        assert (
            client.post(
                "/nassav/api/subtitles/TEST-001",
                {"mode": "invalid"},
                content_type="application/json",
            ).status_code
            == 400
        )
    assert (
        client.put(
            "/nassav/api/subtitles/TEST-001",
            {"language": "../../secret", "srt": SRT},
            content_type="application/json",
        ).status_code
        == 400
    )


@pytest.mark.django_db
def test_import_blocked_by_active_job(client, media):
    SubtitleJob.objects.create(target="TEST-001")
    assert (
        client.put(
            "/nassav/api/subtitles/TEST-001",
            {"language": "ja", "srt": SRT},
            content_type="application/json",
        ).status_code
        == 409
    )


@pytest.mark.django_db
def test_multipart_import_and_bad_language(client, media):
    from django.core.files.uploadedfile import SimpleUploadedFile
    from django.test.client import BOUNDARY, MULTIPART_CONTENT, encode_multipart

    body = encode_multipart(
        BOUNDARY,
        {
            "language": "zh-TW",
            "file": SimpleUploadedFile(
                "example.srt", SRT.encode("utf-8"), content_type="text/plain"
            ),
        },
    )
    assert (
        client.put(
            "/nassav/api/subtitles/TEST-001", body, content_type=MULTIPART_CONTENT
        ).status_code
        == 201
    )
    assert (
        client.put(
            "/nassav/api/subtitles/TEST-001",
            {"language": [], "srt": SRT},
            content_type="application/json",
        ).status_code
        == 400
    )
    assert (
        client.put(
            "/nassav/api/subtitles/TEST-001",
            {"language": "en"},
            content_type="application/json",
        ).status_code
        == 400
    )
    assert not list(media.parent.glob(".nassav-subtitle-import-*"))


def test_native_model_path(tmp_path, monkeypatch):
    import os
    from nassav.subtitles.runner import native_data_path

    directory = tmp_path / "模型"
    if os.name == "nt":
        import ctypes

        alias = tmp_path / "MODELS~1"

        def short_path(original, buffer, size):
            assert original == str(directory.resolve())
            buffer.value = str(alias)
            return len(buffer.value)

        monkeypatch.setattr(ctypes.windll.kernel32, "GetShortPathNameW", short_path)
        assert native_data_path(directory) == alias
        monkeypatch.setattr(
            ctypes.windll.kernel32, "GetShortPathNameW", lambda *args: 0
        )
        with pytest.raises(RuntimeError, match="NASSAV_SUBTITLE_DATA_DIR"):
            native_data_path(directory)
    else:
        assert native_data_path(directory).samefile(directory)


@pytest.mark.parametrize("cancel", [False, True])
def test_engine_process_boundary(settings, tmp_path, cancel):
    import sys
    from nassav.subtitles.engine import UAVEngine

    settings.CONFIG = {
        "Subtitles": {"Python": sys.executable, "DataDir": str(tmp_path)}
    }
    video = tmp_path / "video.mp4"
    video.write_bytes(b"synthetic")
    runner = tmp_path / "engine.py"
    runner.write_text(
        "import argparse,json,pathlib,time\n"
        "p=argparse.ArgumentParser();p.add_argument('--work');a,_=p.parse_known_args();w=pathlib.Path(a.work)\n"
        "(w/'progress.json').write_text(json.dumps({'stage':'test','progress':50}))\n"
        "time.sleep(0.1)\n"
        "(w/'result.json').write_text(json.dumps({'no_speech':True}))\n",
        encoding="utf-8",
    )
    engine = UAVEngine()
    engine.runner = runner
    if cancel:
        with pytest.raises(SubtitleCancelled):
            engine.generate(video, "ja", "auto", lambda *args: None, lambda: True)
    else:
        result = engine.generate(video, "ja", "auto", lambda *args: None, lambda: False)
        assert result["no_speech"]
    assert not list(tmp_path.glob(".nassav-subtitle-*"))


@pytest.mark.parametrize(
    "detail, expected",
    [
        ("Speech recognition runtime returned invalid timing", "時間戳"),
        ("TranslationRepeatLimitError: repeated tokens", "翻譯模型重複輸出"),
    ],
)
def test_invalid_timing_process_error_is_reported_without_private_log(
    settings, tmp_path, detail, expected
):
    import sys
    from nassav.subtitles.engine import UAVEngine

    settings.CONFIG = {
        "Subtitles": {"Python": sys.executable, "DataDir": str(tmp_path)}
    }
    runner = tmp_path / "fail.py"
    runner.write_text(
        f"import sys\nprint({'private-file-path: ' + detail!r}, file=sys.stderr)\nsys.exit(1)\n",
        encoding="utf-8",
    )
    video = tmp_path / "sample.mp4"
    video.write_bytes(b"sample")
    engine = UAVEngine()
    engine.runner = runner
    result = engine.generate(video, "ja", "extreme", lambda *a: None, lambda: False)
    assert expected in result["error"]
    assert "private-file-path" not in result["error"]


def test_progress_retries_windows_sharing_violation(tmp_path, monkeypatch):
    import json
    from nassav.subtitles import runner

    destination = tmp_path / "progress.json"
    destination.write_text('{"progress":1}', encoding="utf-8")
    original = runner.os.replace
    attempts = []

    def locked_once(source, target):
        attempts.append(source)
        if len(attempts) == 1:
            raise PermissionError("Windows reader holds the destination")
        original(source, target)

    monkeypatch.setattr(runner.os, "replace", locked_once)
    monkeypatch.setattr(runner.time, "sleep", lambda seconds: None)
    assert runner.atomic_json(destination, {"progress": 50})
    assert len(attempts) == 2
    assert json.loads(destination.read_text())["progress"] == 50
    assert not list(tmp_path.glob("*.tmp"))


def test_progress_failure_does_not_abort_engine_but_result_is_required(
    tmp_path, monkeypatch
):
    from nassav.subtitles import runner

    def locked(*args):
        raise PermissionError("Windows sharing violation")

    monkeypatch.setattr(runner.os, "replace", locked)
    monkeypatch.setattr(runner.time, "sleep", lambda seconds: None)
    assert (
        runner.atomic_json(tmp_path / "progress.json", {"progress": 50}, required=False)
        is False
    )
    with pytest.raises(PermissionError):
        runner.atomic_json(tmp_path / "result.json", {"no_speech": False})
    assert not list(tmp_path.glob("*.tmp"))


def test_upstream_child_progress_lock_and_required_results(tmp_path, monkeypatch):
    from types import SimpleNamespace
    from nassav.subtitles import runner

    class WrappedStorageError(OSError):
        def __init__(self, cause):
            super().__init__(str(cause))
            self.cause = cause

    calls = []

    def locked(destination, text):
        calls.append(destination)
        raise WrappedStorageError(PermissionError("reader holds progress receipt"))

    engine = SimpleNamespace(_atomic_write_text=locked)
    monkeypatch.setattr(runner.time, "sleep", lambda seconds: None)
    runner.install_uav_io_compatibility(engine)
    installed = engine._atomic_write_text
    runner.install_uav_io_compatibility(engine)
    assert engine._atomic_write_text is installed
    assert (
        installed(
            str(tmp_path / "uav-translation-worker-example" / "progress.json"), "{}"
        )
        is None
    )
    assert len(calls) == 20
    for required in (
        tmp_path / "result.json",
        tmp_path / "movie.zh-TW.srt",
        tmp_path / "progress.json",
    ):
        with pytest.raises(WrappedStorageError):
            installed(str(required), "required")


def test_upstream_copy_retries_locks_and_preserves_required_failure(
    tmp_path, monkeypatch
):
    import errno
    from types import SimpleNamespace
    from nassav.subtitles import runner

    source = tmp_path / "source.srt"
    destination = tmp_path / "movie.ja.srt"
    source.write_text("new", encoding="utf-8")
    destination.write_text("old", encoding="utf-8")
    calls = []

    def publish(source, destination):
        calls.append(True)
        if len(calls) < 3:
            raise PermissionError("reader holds SRT")
        destination.write_bytes(source.read_bytes())

    engine = SimpleNamespace(
        _atomic_write_text=lambda *args: None, _atomic_copy=publish
    )
    monkeypatch.setattr(runner.time, "sleep", lambda seconds: None)
    runner.install_uav_io_compatibility(engine)
    engine._atomic_copy(source, destination)
    assert destination.read_text() == "new" and len(calls) == 3

    def blocked(source, destination):
        raise PermissionError("permanent denial")

    engine = SimpleNamespace(
        _atomic_write_text=lambda *args: None, _atomic_copy=blocked
    )
    runner.install_uav_io_compatibility(engine)
    with pytest.raises(PermissionError):
        engine._atomic_copy(source, destination)

    def disk_full(source, destination):
        raise OSError(errno.ENOSPC, "disk full")

    engine = SimpleNamespace(
        _atomic_write_text=lambda *args: None, _atomic_copy=disk_full
    )
    runner.install_uav_io_compatibility(engine)
    with pytest.raises(OSError, match="disk full"):
        engine._atomic_copy(source, destination)


def test_upstream_retries_transient_lock_but_not_disk_full(tmp_path, monkeypatch):
    import errno
    from types import SimpleNamespace
    from nassav.subtitles import runner

    calls = []

    def once_locked(destination, text):
        calls.append(destination)
        if len(calls) == 1:
            raise PermissionError("locked")
        return "saved"

    engine = SimpleNamespace(_atomic_write_text=once_locked)
    monkeypatch.setattr(runner.time, "sleep", lambda seconds: None)
    runner.install_uav_io_compatibility(engine)
    assert engine._atomic_write_text(str(tmp_path / "result.json"), "{}") == "saved"
    assert len(calls) == 2

    def disk_full(destination, text):
        raise OSError(errno.ENOSPC, "disk full")

    engine = SimpleNamespace(_atomic_write_text=disk_full)
    runner.install_uav_io_compatibility(engine)
    with pytest.raises(OSError, match="disk full"):
        engine._atomic_write_text(
            str(tmp_path / "uav-translation-worker-x" / "progress.json"), "{}"
        )


@pytest.mark.django_db
def test_translation_options_round_trip(
    client, media, django_capture_on_commit_callbacks
):
    with (
        patch("nassav.subtitle_views.UAVEngine.available", return_value=True),
        patch("nassav.subtitle_views.model_identity", return_value="verified-model"),
        patch("nassav.subtitle_tasks.generate_subtitles_task.apply_async"),
    ):
        with django_capture_on_commit_callbacks(execute=True):
            response = client.post(
                "/nassav/api/subtitles/TEST-001",
                {
                    "translation": "hy-mt3",
                    "context": False,
                    "mode": "zh",
                },
                content_type="application/json",
            )
        assert response.status_code == 202
        data = client.get("/nassav/api/subtitles/TEST-001").json()["data"]
        assert data["job"]["translation"] == "hy-mt3"
        assert data["job"]["context"] is False
        assert data["hy_mt3_ready"] is True
        assert SubtitleJob.objects.get().translation == "hy-mt3"


@pytest.mark.django_db
def test_translation_missing_model_returns_503(client, media):
    with (
        patch("nassav.subtitle_views.UAVEngine.available", return_value=True),
        patch(
            "nassav.subtitle_views.model_identity", side_effect=ValueError("missing")
        ),
    ):
        response = client.post(
            "/nassav/api/subtitles/TEST-001",
            {
                "translation": "hy-mt3",
            },
            content_type="application/json",
        )
        assert response.status_code == 503
        assert not SubtitleJob.objects.exists()


@pytest.mark.django_db
def test_cancel_recovery_waits_for_shutdown_grace():
    from datetime import timedelta
    from django.utils import timezone
    from nassav.subtitle_models import SubtitleJob
    from nassav.subtitles import service

    job = SubtitleJob.objects.create(target="CANCEL-GRACE", state="cancelling")
    service.recover_stale(job.target)
    job.refresh_from_db()
    assert job.state == "cancelling"
    SubtitleJob.objects.filter(pk=job.pk).update(
        updated_at=timezone.now() - timedelta(seconds=61)
    )
    service.recover_stale(job.target)
    job.refresh_from_db()
    assert job.state == "cancelled" and job.stage == "cancelled"


def test_upstream_workspace_uses_job_directory_and_cleans_on_error(tmp_path):
    from types import SimpleNamespace
    from nassav.subtitles.runner import install_workspace

    engine = SimpleNamespace()
    work = tmp_path / "jobs"
    work.mkdir()
    install_workspace(engine, work)
    with pytest.raises(RuntimeError):
        with engine._destination_workspace(
            str(tmp_path / "videos" / "movie.mp4")
        ) as folder:
            scratch = Path(folder)
            assert scratch.parent == work
            (scratch / "audio.wav").write_bytes(b"test")
            raise RuntimeError("cancelled")
    assert not scratch.exists()


@pytest.mark.django_db
def test_entities_api_saves_deletion_exclusion_and_rejects_stale_revision(
    client, media, tmp_path
):
    with patch(
        "nassav.subtitles.engine.configuration",
        return_value={"data": str(tmp_path / "entity-data")},
    ):
        url = "/nassav/api/subtitles/TEST-001/entities"
        book = client.get(url).json()["data"]
        result = client.put(
            url,
            {
                "revision": book["revision"],
                "characters": [],
                "excluded": [
                    {
                        "id": "removed",
                        "name_ja": "田中",
                        "name_en": "Tanaka",
                        "aliases": [],
                    }
                ],
            },
            content_type="application/json",
        )
        assert result.status_code == 200
        saved = result.json()["data"]
        assert saved["excluded"][0]["excluded_at"]
        assert client.get(url).json()["data"]["excluded"] == saved["excluded"]
        with patch(
            "nassav.subtitles.entities.os.replace", side_effect=OSError("disk full")
        ):
            failed = client.put(
                url,
                {"revision": saved["revision"], "characters": [], "excluded": []},
                content_type="application/json",
            )
        assert failed.status_code == 503
        assert client.get(url).json()["data"]["excluded"] == saved["excluded"]
        stale = client.put(
            url,
            {"revision": 0, "characters": [], "excluded": []},
            content_type="application/json",
        )
        assert stale.status_code == 400
        assert client.get(url).json()["data"]["excluded"] == saved["excluded"]

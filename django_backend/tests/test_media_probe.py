"""ffprobe 片長讀取。"""

import subprocess

from nassav.media_probe import probe_duration_seconds


def test_probe_duration_seconds_rounds_ffprobe_output(tmp_path, monkeypatch):
    video = tmp_path / "SAMPLE.mp4"
    video.write_bytes(b"video")

    def fake_run(cmd, **kwargs):
        assert cmd[-1] == str(video)
        return subprocess.CompletedProcess(cmd, 0, stdout="125.4\n", stderr="")

    monkeypatch.setattr("nassav.media_probe.subprocess.run", fake_run)

    assert probe_duration_seconds(video) == 125


def test_probe_duration_seconds_returns_none_when_probe_fails(tmp_path, monkeypatch):
    video = tmp_path / "SAMPLE.mp4"
    video.write_bytes(b"video")

    def fake_run(cmd, **kwargs):
        return subprocess.CompletedProcess(cmd, 1, stdout="", stderr="error")

    monkeypatch.setattr("nassav.media_probe.subprocess.run", fake_run)

    assert probe_duration_seconds(video) is None


def test_probe_duration_seconds_missing_file(tmp_path):
    assert probe_duration_seconds(tmp_path / "missing.mp4") is None

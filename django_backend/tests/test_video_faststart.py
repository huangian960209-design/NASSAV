#!/usr/bin/env python
"""faststart 偵測與開關行為。

運行方式：
    uv run pytest tests/test_video_faststart.py -v
"""

from nassav.video_faststart import ensure_faststart, has_faststart_moov


def _box(box_type: bytes, payload: bytes = b"") -> bytes:
    size = 8 + len(payload)
    return size.to_bytes(4, "big") + box_type + payload


def _write_mp4(path, atom_types):
    data = b"".join(_box(name, b"\x00" * 16) for name in atom_types)
    path.write_bytes(data)
    return path


def test_has_faststart_moov_true_when_moov_before_mdat(tmp_path):
    mp4 = _write_mp4(tmp_path / "a.mp4", [b"ftyp", b"moov", b"mdat"])
    assert has_faststart_moov(mp4) is True


def test_has_faststart_moov_false_when_moov_after_mdat(tmp_path):
    mp4 = _write_mp4(tmp_path / "b.mp4", [b"ftyp", b"mdat", b"moov"])
    assert has_faststart_moov(mp4) is False


def test_has_faststart_moov_none_when_no_moov(tmp_path):
    mp4 = _write_mp4(tmp_path / "c.mp4", [b"ftyp", b"mdat"])
    assert has_faststart_moov(mp4) is None


def test_has_faststart_moov_handles_64bit_size(tmp_path):
    # size==1 表示用 64-bit largesize，moov 在前應判定為 faststart
    ftyp = _box(b"ftyp", b"\x00" * 16)
    moov_payload = b"\x00" * 16
    moov = (
        (1).to_bytes(4, "big")
        + b"moov"
        + (16 + len(moov_payload)).to_bytes(8, "big")
        + moov_payload
    )
    mdat = _box(b"mdat", b"\x00" * 16)
    (tmp_path / "d.mp4").write_bytes(ftyp + moov + mdat)
    assert has_faststart_moov(tmp_path / "d.mp4") is True


def test_ensure_faststart_returns_true_when_already_faststart(tmp_path):
    mp4 = _write_mp4(tmp_path / "e.mp4", [b"ftyp", b"moov", b"mdat"])
    assert ensure_faststart(mp4, enabled=True) is True


def test_ensure_faststart_disabled_returns_false(tmp_path):
    mp4 = _write_mp4(tmp_path / "f.mp4", [b"ftyp", b"mdat", b"moov"])
    assert ensure_faststart(mp4, enabled=False) is False


def test_ensure_faststart_skips_non_mp4(tmp_path):
    bogus = tmp_path / "g.mp4"
    bogus.write_bytes(b"not an mp4 file at all")
    assert ensure_faststart(bogus, enabled=True) is False

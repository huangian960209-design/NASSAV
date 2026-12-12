from nassav.missav_hls import _fix_ts


def test_fix_ts_strips_jpeg_prefix():
    prefix = b"\xff\xd8\xff" + b"\x00" * 100
    ts_packet = bytes([0x47, 0x40, 0x00]) + b"\x00" * 185
    ts_packet2 = bytes([0x47, 0x41, 0x00]) + b"\x00" * 185
    payload = prefix + ts_packet + ts_packet2
    fixed = _fix_ts(payload)
    assert fixed.startswith(b"\x47")
    assert len(fixed) == len(ts_packet) + len(ts_packet2)


def test_fix_ts_passthrough_without_image_prefix():
    raw = b"\x47" + b"\x00" * 200
    assert _fix_ts(raw) is raw

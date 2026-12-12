"""把已下載的 MP4 轉成 faststart（moov 置於檔頭）。

瀏覽器播放 MP4 需要先讀到 `moov`。若 `moov` 在檔尾，播放器得先探測檔尾再
重新 seek 才能解出第一幀，直向劇院對位精華起點時特別明顯。這裡用
`ffmpeg -c copy -movflags +faststart` 不重新編碼，只把 `moov` 搬到檔頭。
"""

from __future__ import annotations

import os
import subprocess
from pathlib import Path

from django.conf import settings
from loguru import logger

_MAX_TOP_LEVEL_ATOMS = 64


def _read_top_level_atoms(path: Path) -> list[str]:
    """回傳 MP4 最上層 box 的型別順序（如 ['ftyp', 'moov', 'mdat']）。"""
    atoms: list[str] = []
    try:
        total = path.stat().st_size
    except OSError:
        return atoms
    if total < 8:
        return atoms
    with path.open("rb") as handle:
        offset = 0
        while offset + 8 <= total:
            handle.seek(offset)
            header = handle.read(8)
            if len(header) < 8:
                break
            size = int.from_bytes(header[0:4], "big")
            atom_type = header[4:8].decode("latin-1", "replace")
            if size == 1:
                extended = handle.read(8)
                if len(extended) < 8:
                    break
                size = int.from_bytes(extended, "big")
            elif size == 0:
                size = total - offset
            if size < 8:
                break
            atoms.append(atom_type)
            offset += size
            if len(atoms) >= _MAX_TOP_LEVEL_ATOMS:
                break
    return atoms


def has_faststart_moov(path: Path) -> bool | None:
    """`moov` 是否在 `mdat` 之前。

    回傳 True/False；若不是可解析的標準 MP4（找不到 moov）則回傳 None。
    """
    atoms = _read_top_level_atoms(Path(path))
    if "moov" not in atoms:
        return None
    if "mdat" not in atoms:
        return True
    return atoms.index("moov") < atoms.index("mdat")


def ensure_faststart(path: Path | str, *, enabled: bool | None = None) -> bool:
    """確保檔案為 faststart。已是則直接回傳 True；需要時以 ffmpeg 就地重排。

    Args:
        path: MP4 檔案路徑。
        enabled: 覆寫設定開關；省略時讀 `settings.VIDEO_FASTSTART_ENABLED`。

    Returns:
        檔案最終是否為 faststart（成功或本來就是回傳 True）。
    """
    target = Path(path)
    if enabled is None:
        enabled = bool(getattr(settings, "VIDEO_FASTSTART_ENABLED", True))
    if not enabled or not target.is_file():
        return False

    state = has_faststart_moov(target)
    if state is True:
        return True
    if state is None:
        # 非標準 MP4（或無法解析 box），不動它。
        return False

    tmp = target.with_name(f"{target.stem}.faststart.tmp.mp4")
    try:
        result = subprocess.run(
            [
                "ffmpeg",
                "-hide_banner",
                "-loglevel",
                "error",
                "-nostdin",
                "-i",
                str(target),
                "-map",
                "0",
                "-c",
                "copy",
                "-movflags",
                "+faststart",
                "-y",
                str(tmp),
            ],
            capture_output=True,
            text=True,
            check=False,
        )
        if result.returncode != 0 or not tmp.is_file():
            logger.warning(f"faststart 重排失敗 {target.name}: {result.stderr.strip()}")
            return False
        os.replace(tmp, target)
        logger.info(f"faststart 完成: {target.name}")
        return True
    except FileNotFoundError:
        logger.warning("找不到 ffmpeg，略過 faststart")
        return False
    except Exception as exc:  # noqa: BLE001 - 轉檔失敗不應中斷下載流程
        logger.warning(f"faststart 發生例外 {target.name}: {exc}")
        return False
    finally:
        if tmp.exists():
            try:
                tmp.unlink()
            except OSError:
                pass

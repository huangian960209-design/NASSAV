"""下載資料夾有變動時自動掃描入庫。"""

from __future__ import annotations

import logging
import os
import sys
import threading
import time
from pathlib import Path

logger = logging.getLogger(__name__)
_started = False


def _signature(root: Path) -> tuple:
    if not root.exists():
        return ()
    items = []
    for path in root.rglob("*"):
        if not path.is_file() or path.name.startswith("."):
            continue
        try:
            stat = path.stat()
        except OSError:
            continue
        items.append((str(path), stat.st_size, stat.st_mtime_ns))
    return tuple(sorted(items))


def _loop() -> None:
    from django.db import close_old_connections

    from .paths import meta_root, xvideo_root
    from .scan import scan_xvideo_library

    def scan() -> None:
        close_old_connections()
        try:
            summary = scan_xvideo_library()
        except Exception:
            logger.exception("X 影片自動掃描失敗")
            return
        logger.info("X 影片自動掃描 %s", summary)

    try:
        scan()
        last = _signature(xvideo_root()) + _signature(meta_root())
    except Exception:
        logger.exception("X 影片自動掃描未啟動")
        return
    while True:
        time.sleep(2)
        try:
            current = _signature(xvideo_root()) + _signature(meta_root())
        except Exception:
            logger.exception("X 影片資料夾無法讀取")
            continue
        if current == last:
            continue
        time.sleep(2)
        try:
            current = _signature(xvideo_root()) + _signature(meta_root())
        except Exception:
            logger.exception("X 影片資料夾無法讀取")
            continue
        if current == last:
            continue
        last = current
        scan()


def start_xvideo_watcher() -> None:
    global _started
    watch_flag = os.getenv("NYXIA_XVIDEO_WATCH")
    if watch_flag is None:
        watch_flag = os.getenv("NASSAV_XVIDEO_WATCH", "1")
    if _started or watch_flag == "0":
        return
    command = " ".join(sys.argv).lower()
    if "pytest" in command or not any(
        token in command for token in ("uvicorn", "runserver", "daphne")
    ):
        return
    _started = True
    threading.Thread(target=_loop, name="xvideo-watch", daemon=True).start()

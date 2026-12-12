#!/usr/bin/env python3
"""
把 VIDEO_DIR 內既有的 MP4 補成 faststart（moov 置於檔頭）。

功能：
    掃描已下載影片，對 moov 不在檔頭的檔案用 `ffmpeg -c copy -movflags +faststart`
    就地重排，讓手機劇院首幀更快開播。新下載的影片已於下載完成時自動處理，
    這支腳本用來一次補齊歷史檔案。

用法：
    # 預覽（不改檔案），列出需要處理的影片
    uv run python scripts/ensure_faststart.py --dry-run

    # 實際執行
    uv run python scripts/ensure_faststart.py --apply

    # 限制處理數量
    uv run python scripts/ensure_faststart.py --apply --limit 50

依賴：
    - ffmpeg（faststart 重排）

注意：
    - 預設為 --dry-run，不會改動任何檔案。
    - --apply 才會真正重排；重排以暫存檔產生後原子替換，過程需短暫額外磁碟空間。
"""

import argparse
import os
import sys
from pathlib import Path


def setup_django():
    project_root = Path(__file__).resolve().parents[1]
    if str(project_root) not in sys.path:
        sys.path.insert(0, str(project_root))
    os.environ.setdefault("DJANGO_SETTINGS_MODULE", "django_project.settings")
    import django

    django.setup()


def main():
    parser = argparse.ArgumentParser(description="補齊既有 MP4 的 faststart")
    group = parser.add_mutually_exclusive_group()
    group.add_argument(
        "--dry-run",
        action="store_true",
        help="只列出需要處理的檔案，不改動（預設）",
    )
    group.add_argument("--apply", action="store_true", help="實際執行 faststart 重排")
    parser.add_argument("--limit", type=int, default=0, help="最多處理幾個檔案")
    args = parser.parse_args()

    setup_django()
    from django.conf import settings

    from nassav.video_faststart import ensure_faststart, has_faststart_moov

    video_dir = Path(settings.VIDEO_DIR)
    files = sorted(video_dir.glob("*.mp4"))
    pending = []
    for path in files:
        state = has_faststart_moov(path)
        if state is False:
            pending.append(path)

    print(f"共 {len(files)} 個檔案，需處理 {len(pending)} 個")
    if args.limit > 0:
        pending = pending[: args.limit]

    if not args.apply:
        for path in pending:
            print(f"[dry-run] 需 faststart: {path.name}")
        print("預覽模式結束，使用 --apply 才會實際重排")
        return

    done = 0
    for path in pending:
        if ensure_faststart(path, enabled=True):
            done += 1
            print(f"[ok] {path.name}")
        else:
            print(f"[skip] {path.name}")
    print(f"完成 {done}/{len(pending)}")


if __name__ == "__main__":
    main()

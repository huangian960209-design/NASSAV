"""Read-only directory sizes, counting each hard-linked file once."""

import argparse
import json
import os
import stat
from pathlib import Path


def scan(root: Path) -> dict:
    """Skip symlinks/reparse points and deduplicate by volume and file ID."""
    seen = set()
    pending = [root]
    files = logical = unique = duplicates = skipped = 0
    errors = []
    while pending:
        directory = pending.pop()
        try:
            with os.scandir(directory) as entries:
                for entry in entries:
                    try:
                        # DirEntry.stat() can return st_ino=0 on Windows.
                        info = os.stat(entry.path, follow_symlinks=False)
                        if stat.S_ISLNK(info.st_mode) or (
                            getattr(info, "st_file_attributes", 0) & 0x400
                        ):
                            skipped += 1
                            continue
                        if stat.S_ISDIR(info.st_mode):
                            pending.append(Path(entry.path))
                            continue
                        if not stat.S_ISREG(info.st_mode):
                            continue
                        if not info.st_ino:
                            raise OSError(
                                "File identity unavailable; cannot deduplicate"
                            )
                        files += 1
                        logical += info.st_size
                        identity = (info.st_dev, info.st_ino)
                        if identity in seen:
                            duplicates += 1
                        else:
                            seen.add(identity)
                            unique += info.st_size
                    except OSError as exc:
                        errors.append(f"{entry.path}: {exc}")
        except OSError as exc:
            errors.append(f"{directory}: {exc}")
    return {
        "root": str(root),
        "files": files,
        "logical_bytes": logical,
        "unique_bytes": unique,
        "duplicate_paths": duplicates,
        "skipped_links": skipped,
        "errors": errors,
    }


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "path", nargs="?", default=str(Path(__file__).resolve().parent.parent)
    )
    parser.add_argument("--json", action="store_true", help="Print byte counts as JSON")
    args = parser.parse_args()
    root = Path(os.path.abspath(args.path))
    if root.is_symlink() or root.is_junction() or not root.is_dir():
        parser.error("Path must be a real directory, not a directory link")
    report = scan(root)
    if args.json:
        print(json.dumps(report, ensure_ascii=True, indent=2))
    else:
        print(f"Directory: {root}")
        for label, key in [
            ("Logical total", "logical_bytes"),
            ("Hard-link deduplicated", "unique_bytes"),
        ]:
            value = report[key]
            print(f"{label}: {value / 1024**3:.2f} GiB ({value:,} bytes)")
        print(
            f"Files: {report['files']:,}; duplicate paths: {report['duplicate_paths']:,}"
        )
        print(f"Skipped links/reparse points: {report['skipped_links']:,}")
        print("Deduplicated size is logical data, not reclaimable/free disk space.")
        print(
            "Compression, sparse files and links outside this directory affect physical usage."
        )
        for error in report["errors"]:
            print(f"ERROR: {error}")
    return 1 if report["errors"] else 0


if __name__ == "__main__":
    raise SystemExit(main())

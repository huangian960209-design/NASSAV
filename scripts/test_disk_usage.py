"""Regression checks for hard-link counting and directory traversal."""

import os
import tempfile
import unittest
from pathlib import Path

from disk_usage import scan


class DiskUsageTests(unittest.TestCase):
    def test_hard_links_are_counted_once_but_copies_are_separate(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            original = root / "original"
            original.write_bytes(b"data")
            os.link(original, root / "hardlink")
            (root / "copy").write_bytes(b"data")
            report = scan(root)
            self.assertEqual(report["logical_bytes"], 12)
            self.assertEqual(report["unique_bytes"], 8)
            self.assertEqual(report["duplicate_paths"], 1)
            self.assertEqual(report["errors"], [])

    def test_directory_link_does_not_traverse_outside_root(self):
        with tempfile.TemporaryDirectory() as directory:
            parent = Path(directory)
            root = parent / "root"
            root.mkdir()
            outside = parent / "outside"
            outside.mkdir()
            (outside / "data").write_bytes(b"outside")
            link = root / "link"
            if os.name == "nt":
                import subprocess

                subprocess.run(
                    ["cmd", "/c", "mklink", "/J", str(link), str(outside)],
                    check=True,
                    capture_output=True,
                )
            else:
                link.symlink_to(outside, target_is_directory=True)
            report = scan(root)
            self.assertEqual(report["unique_bytes"], 0)
            self.assertEqual(report["skipped_links"], 1)
            self.assertEqual(report["errors"], [])


if __name__ == "__main__":
    unittest.main()

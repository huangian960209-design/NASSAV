"""Bounded live MissAV transport probe, without modifying library files or records.

Usage: uv run python scripts/check_missav_download.py --avid CODE [--segments 2]
       [--ca-file PATH] [--refresh]
Requires ffmpeg/ffprobe on PATH. Downloads 1–8 segments into a cleaned temporary
directory, remuxes to MP4 and checks the resulting container with ffprobe.
"""

import argparse
from functools import partial
import json
import os
from pathlib import Path
import subprocess
import sys
from tempfile import TemporaryDirectory


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--avid", required=True)
    parser.add_argument("--segments", type=int, choices=range(1, 9), default=2)
    parser.add_argument("--ca-file")
    parser.add_argument("--refresh", action="store_true")
    args = parser.parse_args()
    sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
    os.environ.setdefault("DJANGO_SETTINGS_MODULE", "django_project.settings")
    import django

    django.setup()
    from django.conf import settings
    from nassav import missav_hls
    from nassav.models import AVResource
    from nassav.m3u8downloader.MissAVHLS import MissAVHLS
    from nassav.source.SourceManager import source_manager

    if args.refresh:
        info, _, _, _ = source_manager.get_info_from_source(args.avid, "MissAV")
        if not info:
            raise RuntimeError("Could not resolve current MissAV stream")
        url = info.m3u8
    else:
        resource = AVResource.objects.get(
            avid=args.avid.upper(), source__iexact="MissAV"
        )
        url = resource.m3u8
    if args.ca_file:
        missav_hls.requests.Session = partial(
            missav_hls.requests.Session, verify=args.ca_file
        )
    fetch = missav_hls._fetch

    def limited_fetch(target, *params, **kwargs):
        data = fetch(target, *params, **kwargs)
        if target != url:
            return data
        output = []
        count = 0
        for line in data.decode("utf-8-sig").splitlines():
            if line.strip() == "#EXT-X-ENDLIST":
                continue
            output.append(line)
            if line.strip() and not line.lstrip().startswith("#"):
                count += 1
                if count == args.segments:
                    break
        return ("\n".join(output) + "\n#EXT-X-ENDLIST\n").encode()

    missav_hls._fetch = limited_fetch
    domain = settings.SOURCE_CONFIG.get("missav", {}).get("domain", "missav.ai")
    with TemporaryDirectory(prefix="nassav-missav-probe-") as temp:
        MissAVHLS(proxy=settings.DOWNLOAD_PROXY_URL or None).download(
            url,
            Path(temp),
            "probe",
            f"https://{domain}/",
            "Mozilla/5.0",
        )
        result = subprocess.run(
            [
                "ffprobe",
                "-v",
                "error",
                "-show_entries",
                "format=duration,size",
                "-of",
                "json",
                str(Path(temp) / "probe.mp4"),
            ],
            capture_output=True,
            text=True,
            encoding="utf-8",
            errors="replace",
            check=True,
        )
        print(
            json.dumps(
                {
                    "avid": args.avid.upper(),
                    "requested_segments": args.segments,
                    "mp4": json.loads(result.stdout),
                },
                ensure_ascii=False,
            )
        )


if __name__ == "__main__":
    main()

"""List or queue missing subtitles for downloaded library and X videos."""

from django.core.management.base import BaseCommand, CommandError
from nassav.models import AVResource, XVideo
from nassav.subtitles.engine import UAVEngine
from nassav.subtitles.files import media_path, tracks
from nassav.subtitles.service import enqueue


class Command(BaseCommand):
    help = "掃描已入庫影片缺少的字幕；預設只列出，--enqueue 加入背景佇列"

    def add_arguments(self, parser):
        parser.add_argument("--enqueue", action="store_true")
        parser.add_argument("--limit", type=int, default=20)
        parser.add_argument("--mode", choices=("ja", "en", "zh", "all"), default="all")
        parser.add_argument(
            "--quality", choices=("auto", "fast", "balanced", "quality"), default="auto"
        )

    def handle(self, *args, **options):
        if not 1 <= options["limit"] <= 1000:
            raise CommandError("limit 必須介於 1 與 1000")
        if options["enqueue"] and not UAVEngine().available():
            raise CommandError("請先設定 NASSAV_SUBTITLE_PYTHON")
        wanted = (
            {"ja", "en", "zh-TW"}
            if options["mode"] == "all"
            else {"zh-TW" if options["mode"] == "zh" else options["mode"]}
        )
        count = 0
        sources = (
            AVResource.objects.order_by("avid")
            .values_list("avid", flat=True)
            .iterator(),
            (
                f"x:{pk}"
                for pk in XVideo.objects.filter(file_exists=True)
                .order_by("pk")
                .values_list("pk", flat=True)
                .iterator()
            ),
        )
        for source in sources:
            for target in source:
                try:
                    target, video = media_path(target)
                except (OSError, ValueError):
                    continue
                if wanted <= {track["language"] for track in tracks(video)}:
                    continue
                if options["enqueue"]:
                    enqueue(target, options["mode"], options["quality"])
                self.stdout.write(target)
                count += 1
                if count >= options["limit"]:
                    return

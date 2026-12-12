"""Usage: uv run python manage.py prune_analytics (raw events only)."""

from django.core.management.base import BaseCommand
from nassav.analytics_service import maintain_analytics


class Command(BaseCommand):
    help = "依洞察設定清理過期原始事件，保留每日統計和回顧快照"

    def handle(self, *args, **options):
        self.stdout.write(f"Deleted {maintain_analytics()} expired events")

"""Fill missing MissAV metadata from saved detail HTML; dry-run by default.

Usage: uv run python manage.py backfill_missav_metadata --avid CODE [--avid CODE] [--apply]
"""

from pathlib import Path

from django.conf import settings
from django.core.management.base import BaseCommand
from django.db import transaction

from nassav.models import AVResource, Actor, Genre, Publisher
from nassav.source.missav_metadata import parse_missav_metadata


class Command(BaseCommand):
    help = "Fill only missing MissAV detail metadata from saved HTML (no network)."

    def add_arguments(self, parser):
        parser.add_argument("--avid", action="append", required=True)
        parser.add_argument("--apply", action="store_true")

    def handle(self, *args, **options):
        for avid in dict.fromkeys(value.upper() for value in options["avid"]):
            resource = AVResource.objects.filter(
                avid=avid, source__iexact="MissAV"
            ).first()
            if resource is None or Path(avid).name != avid:
                self.stdout.write(f"{avid}: skipped (not a MissAV resource)")
                continue
            path = Path(settings.COVER_DIR) / f"{avid}.html"
            if not path.is_file():
                self.stdout.write(f"{avid}: skipped (no saved HTML)")
                continue
            parsed = parse_missav_metadata(path.read_text(encoding="utf-8"))
            if not options["apply"]:
                self.stdout.write(
                    f"{avid}: available fields={','.join(sorted(parsed))} (dry-run)"
                )
                continue
            with transaction.atomic():
                resource = AVResource.objects.select_for_update().get(pk=resource.pk)
                metadata = dict(resource.metadata or {})
                overrides = metadata.get("user_production") or {}
                changes = []
                for field, value in parsed.items():
                    if field in overrides or metadata.get(field):
                        continue
                    if field in {"actors", "genres", "label"}:
                        manager, model = {
                            "actors": (resource.actors, Actor),
                            "genres": (resource.genres, Genre),
                            "label": (resource.publishers, Publisher),
                        }[field]
                        if manager.exists():
                            continue
                        for name in value if isinstance(value, list) else [value]:
                            if model is Actor:
                                from nassav.actor_identity import resolve_actor

                                obj = resolve_actor(name)
                            elif model is Genre:
                                from nassav.genre_identity import resolve_genre

                                obj = resolve_genre(name)
                            else:
                                obj, _ = model.objects.get_or_create(name=name)
                            manager.add(obj)
                    if field == "release_date" and resource.release_date:
                        continue
                    metadata[field] = value
                    changes.append(field)
                    if field == "release_date":
                        resource.release_date = value
                if changes:
                    resource.metadata = metadata
                    fields = ["metadata", "metadata_updated_at"]
                    if "release_date" in changes:
                        fields.append("release_date")
                    resource.save(update_fields=fields)
            self.stdout.write(f"{avid}: filled={','.join(changes) or 'none'}")

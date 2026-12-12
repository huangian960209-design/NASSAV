"""Repair category script variants for selected resources, dry-run by default."""

from typing import Any, cast

from django.core.management.base import BaseCommand
from django.db import transaction

from nassav.genre_identity import resolve_genre, traditional_genre
from nassav.models import AVResource


class Command(BaseCommand):
    help = (
        "Normalize genre names and reuse traditional IDs without deleting categories."
    )

    def add_arguments(self, parser):
        group = parser.add_mutually_exclusive_group(required=True)
        group.add_argument("--avid", action="append")
        group.add_argument("--source")
        parser.add_argument("--apply", action="store_true")

    def handle(self, *args, **options):
        qs = cast(Any, AVResource).objects.all()
        if options["avid"]:
            qs = qs.filter(avid__in=[value.upper() for value in options["avid"]])
        else:
            qs = qs.filter(source__iexact=options["source"])
        changed = 0
        for pk in qs.values_list("pk", flat=True).iterator():
            with cast(Any, transaction.atomic()):
                resource = cast(Any, AVResource).objects.select_for_update().get(pk=pk)
                before = list(resource.genres.values_list("name", flat=True))
                after = list(
                    dict.fromkeys(traditional_genre(value) for value in before)
                )
                if set(before) == set(after):
                    continue
                changed += 1
                self.stdout.write(f"{resource.avid}: {before} -> {after}")
                if options["apply"]:
                    resource.genres.set([resolve_genre(value) for value in after])
                    metadata = dict(resource.metadata or {})
                    if isinstance(metadata.get("genres"), list):
                        metadata["genres"] = list(
                            dict.fromkeys(
                                traditional_genre(value) for value in metadata["genres"]
                            )
                        )
                    resource.metadata = metadata
                    resource.save(update_fields=["metadata", "metadata_updated_at"])
        self.stdout.write(
            f"{'Applied' if options['apply'] else 'Dry-run'}: {changed} resource(s)"
        )

"""Rebind explicit actor aliases for selected resources; dry-run by default."""

from typing import Any, cast

from django.core.management.base import BaseCommand
from django.db import transaction

from nassav.actor_identity import matching_actor_ids
from nassav.models import AVResource


class Command(BaseCommand):
    help = "Repair unambiguous actor links without deleting actor profiles or metadata."

    def add_arguments(self, parser):
        parser.add_argument("--avid", action="append", required=True)
        parser.add_argument("--apply", action="store_true")

    def handle(self, *args, **options):
        for avid in dict.fromkeys(value.upper() for value in options["avid"]):
            with cast(Any, transaction.atomic()):
                resource = (
                    cast(Any, AVResource).objects.select_for_update().get(avid=avid)
                )
                original = list(resource.actors.all())
                ids = set()
                for actor in original:
                    matches = matching_actor_ids(actor.name)
                    ids.add(matches[0] if len(matches) == 1 else actor.pk)
                before = sorted(actor.pk for actor in original)
                if options["apply"]:
                    resource.actors.set(ids)
                self.stdout.write(
                    f"{avid}: {before} -> {sorted(ids)} "
                    f"({'applied' if options['apply'] else 'dry-run'})"
                )

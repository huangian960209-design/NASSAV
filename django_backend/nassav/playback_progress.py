"""Playback position, watch count, and last-watched timestamps."""

from datetime import UTC, datetime

from django.utils import timezone

MAX_PLAYBACK_POSITION_SECONDS = 86400 * 6


class StaleProgressError(Exception):
    """A device sent a progress sample older than the one already stored."""


def parse_client_updated_at(value) -> datetime | None:
    """Parse a client sample time (unix epoch milliseconds); clamp to server now."""
    if value is None or isinstance(value, bool):
        return None
    try:
        millis = float(value)
    except (TypeError, ValueError):
        return None
    if millis <= 0:
        return None
    try:
        sampled = datetime.fromtimestamp(millis / 1000, tz=UTC)
    except (OverflowError, OSError, ValueError):
        return None
    return min(sampled, timezone.now())


def is_stale_progress(resource, client_updated_at: datetime | None) -> bool:
    last = getattr(resource, "last_watched_at", None)
    return bool(client_updated_at and last and client_updated_at < last)


def normalize_playback_position(value) -> int:
    if value is None:
        raise ValueError("playback_position_seconds is required")
    if isinstance(value, bool):
        raise ValueError("playback_position_seconds must be a number")
    try:
        position = int(float(value))
    except (TypeError, ValueError, OverflowError) as exc:
        raise ValueError("playback_position_seconds must be a number") from exc
    if position < 0:
        raise ValueError("playback_position_seconds must be >= 0")
    return min(position, MAX_PLAYBACK_POSITION_SECONDS)


def apply_playback_progress_update(
    resource,
    *,
    position_seconds: int | None = None,
    increment_watch_count: bool = False,
    reset_playback_position: bool = False,
    client_updated_at: datetime | None = None,
) -> list[str]:
    """Mutate resource; return field names to pass to save(update_fields=...).

    When ``client_updated_at`` is given and older than the stored
    ``last_watched_at``, raise ``StaleProgressError`` so a lagging device
    cannot overwrite newer progress from another device.
    """
    if position_seconds is not None and is_stale_progress(resource, client_updated_at):
        raise StaleProgressError("stale playback progress")
    updated: list[str] = []

    if reset_playback_position:
        resource.playback_position_seconds = 0
        updated.append("playback_position_seconds")

    if position_seconds is not None:
        position = normalize_playback_position(position_seconds)
        duration = int(resource.duration or 0)
        if duration > 0 and position >= max(duration - 15, int(duration * 0.92)):
            resource.playback_position_seconds = 0
            resource.watched = True
            updated.extend(["playback_position_seconds", "watched"])
        else:
            resource.playback_position_seconds = position
            updated.append("playback_position_seconds")
            if position >= 120:
                resource.watched = True
                if "watched" not in updated:
                    updated.append("watched")

        resource.last_watched_at = client_updated_at or timezone.now()
        updated.append("last_watched_at")

    if increment_watch_count:
        resource.watch_count = int(resource.watch_count or 0) + 1
        updated.append("watch_count")

    return list(dict.fromkeys(updated))

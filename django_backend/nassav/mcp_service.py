"""Read-only, transport-independent projections of the local video library."""

from abc import ABC, abstractmethod
from datetime import datetime

from django.db.models import Count, Q, Sum

from nassav.models import AVResource


class LibraryReader(ABC):
    @abstractmethod
    def search(self, query: str, limit: int, offset: int, favorite: bool | None): ...

    @abstractmethod
    def details(self, avid: str): ...

    @abstractmethod
    def history(self, since: datetime | None, limit: int, offset: int): ...

    @abstractmethod
    def statistics(self): ...

    @abstractmethod
    def preferences(self): ...

    @abstractmethod
    def status(self): ...


def _projection(resource: AVResource) -> dict:
    # Deliberately omit raw metadata, notes, paths, stream URLs and credentials.
    return {
        "avid": resource.avid,
        "title": resource.translated_title
        or resource.original_title
        or resource.source_title,
        "duration_seconds": resource.duration,
        "available_locally": resource.file_exists,
        "is_favorite": resource.is_favorite,
        "rating": resource.rating,
        "watched": resource.watched,
        "watch_count": resource.watch_count,
        "playback_position_seconds": resource.playback_position_seconds,
        "last_watched_at": resource.last_watched_at.isoformat()
        if resource.last_watched_at
        else None,
        "actors": [actor.name for actor in resource.actors.all()],
        "genres": [genre.name for genre in resource.genres.all()],
    }


def _page(queryset, limit: int, offset: int) -> dict:
    if not 1 <= limit <= 50 or not 0 <= offset <= 10000:
        raise ValueError("limit must be 1..50 and offset must be 0..10000")
    rows = list(
        queryset.prefetch_related("actors", "genres")[offset : offset + limit + 1]
    )
    has_more = len(rows) > limit
    pagination_limit_reached = has_more and offset + limit > 10000
    return {
        "items": [_projection(row) for row in rows[:limit]],
        "next_offset": offset + limit
        if has_more and not pagination_limit_reached
        else None,
        "pagination_limit_reached": pagination_limit_reached,
    }


class DjangoLibraryReader(LibraryReader):
    def search(self, query: str, limit: int = 20, offset: int = 0, favorite=None):
        if len(query) > 200:
            raise ValueError("query must contain at most 200 characters")
        rows = AVResource.objects.all()
        if query.strip():
            rows = rows.filter(
                Q(avid__icontains=query.strip())
                | Q(original_title__icontains=query.strip())
                | Q(translated_title__icontains=query.strip())
                | Q(source_title__icontains=query.strip())
                | Q(actors__name__icontains=query.strip())
                | Q(genres__name__icontains=query.strip())
            ).distinct()
        if favorite is not None:
            rows = rows.filter(is_favorite=favorite)
        return _page(rows.order_by("avid"), limit, offset)

    def details(self, avid: str):
        if not avid or len(avid) > 50:
            raise ValueError("avid must contain 1..50 characters")
        resource = (
            AVResource.objects.prefetch_related("actors", "genres")
            .filter(avid=avid)
            .first()
        )
        if resource is None:
            raise ValueError("Video not found")
        return _projection(resource)

    def history(self, since: datetime | None = None, limit: int = 20, offset: int = 0):
        rows = AVResource.objects.filter(last_watched_at__isnull=False)
        if since is not None:
            rows = rows.filter(last_watched_at__gte=since)
        return {
            **_page(rows.order_by("-last_watched_at", "avid"), limit, offset),
            "basis": "Latest playback per video; not a session/event history.",
        }

    def statistics(self):
        totals = AVResource.objects.aggregate(
            videos=Count("id"),
            watched_videos=Count("id", filter=Q(watched=True)),
            favorites=Count("id", filter=Q(is_favorite=True)),
            lifetime_play_starts=Sum("watch_count"),
        )
        totals["lifetime_play_starts"] = totals["lifetime_play_starts"] or 0
        return {
            **totals,
            "actual_watch_seconds": None,
            "basis": "Lifetime counters. Playback position is not watch duration; watched may mean 120 seconds played, not completion.",
        }

    def preferences(self):
        favorites = AVResource.objects.filter(is_favorite=True)
        return {
            "basis": "Explicit favorites only; not inferred viewing preferences.",
            "actors": list(
                favorites.filter(actors__isnull=False)
                .values("actors__name")
                .annotate(favorite_videos=Count("id", distinct=True))
                .order_by("-favorite_videos", "actors__name")[:10]
            ),
            "genres": list(
                favorites.filter(genres__isnull=False)
                .values("genres__name")
                .annotate(favorite_videos=Count("id", distinct=True))
                .order_by("-favorite_videos", "genres__name")[:10]
            ),
        }

    def status(self):
        return {
            "scope": "AVResource library; X video library is not included.",
            "read_only": True,
            **AVResource.objects.aggregate(
                videos=Count("id"),
                locally_available=Count("id", filter=Q(file_exists=True)),
                recorded_bytes=Sum("file_size", filter=Q(file_exists=True)),
            ),
            "basis": "Database flags and recorded sizes; no filesystem scan.",
        }

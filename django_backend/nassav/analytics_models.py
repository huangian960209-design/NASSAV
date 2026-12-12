"""Local, single-operator analytics; deliberately independent of library rows."""

from django.db import models
from django.utils import timezone


class AnalyticsSettings(models.Model):
    enabled = models.BooleanField(default=True)
    generation = models.PositiveIntegerField(default=0)
    raw_retention_days = models.PositiveIntegerField(default=90)
    weights = models.JSONField(default=dict)


class AnalyticsEvent(models.Model):
    id = models.UUIDField(primary_key=True)
    session = models.UUIDField(db_index=True)
    target = models.CharField(max_length=200, db_index=True)
    kind = models.CharField(max_length=32)
    occurred_at = models.DateTimeField(db_index=True)
    payload = models.JSONField(default=dict)
    received_at = models.DateTimeField(default=timezone.now, db_index=True)


class WatchSession(models.Model):
    id = models.UUIDField(primary_key=True)
    target = models.CharField(max_length=200, db_index=True)
    started_at = models.DateTimeField()
    last_at = models.DateTimeField()
    seconds = models.FloatField(default=0)


class VideoDailyStat(models.Model):
    day = models.DateField(db_index=True)
    target = models.CharField(max_length=200, db_index=True)
    seconds = models.FloatField(default=0)
    content_seconds = models.FloatField(default=0)
    skipped_seconds = models.FloatField(default=0)
    ranges = models.JSONField(default=list)
    hours = models.JSONField(default=dict)
    bins = models.JSONField(default=dict)
    actions = models.JSONField(default=dict)
    metadata = models.JSONField(default=dict)

    class Meta:
        constraints = (
            models.UniqueConstraint(
                fields=["day", "target"], name="analytics_day_target"
            ),
        )


class PeriodicRecap(models.Model):
    period = models.CharField(max_length=40, unique=True)
    snapshot = models.JSONField(default=dict)
    created_at = models.DateTimeField(default=timezone.now)


class AchievementRecord(models.Model):
    key = models.CharField(max_length=64, unique=True)
    unlocked_at = models.DateTimeField(default=timezone.now)

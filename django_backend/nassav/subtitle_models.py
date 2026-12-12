"""Durable, single-flight subtitle jobs, independent of the download lifecycle."""

import uuid

from django.db import models
from django.utils import timezone


class SubtitleJob(models.Model):
    target = models.CharField(max_length=200, primary_key=True)
    attempt = models.UUIDField(default=uuid.uuid4)
    state = models.CharField(max_length=16, default="queued", db_index=True)
    mode = models.CharField(max_length=8, default="all")
    quality = models.CharField(max_length=16, default="auto")
    translation = models.CharField(max_length=16, default="local")
    context = models.BooleanField(default=True)
    refine = models.BooleanField(default=False)
    rerecognize = models.BooleanField(default=False)
    segmentation = models.JSONField(default=dict)
    operation = models.CharField(max_length=16, default="generate")
    languages = models.JSONField(default=list)
    quality_report = models.JSONField(default=dict)
    stage = models.CharField(max_length=64, default="queued")
    progress = models.PositiveSmallIntegerField(null=True, blank=True)
    error = models.TextField(blank=True, default="")
    no_speech = models.BooleanField(default=False)
    updated_at = models.DateTimeField(default=timezone.now, db_index=True)

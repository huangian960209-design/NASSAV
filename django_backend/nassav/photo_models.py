"""Photo library records, independent of AV and X video metadata."""

import uuid

from django.db import models


class Photo(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    title = models.CharField(max_length=255, db_index=True)
    filename = models.CharField(max_length=255)
    format = models.CharField(max_length=8)
    width = models.PositiveIntegerField()
    height = models.PositiveIntegerField()
    size = models.PositiveBigIntegerField()
    tags = models.JSONField(default=list)
    albums = models.JSONField(default=list)
    sha256 = models.CharField(max_length=64, unique=True)
    source_path = models.TextField(blank=True, default="")
    source_signature = models.CharField(max_length=80, blank=True, default="")
    source_url = models.URLField(blank=True, default="")
    source_account = models.CharField(max_length=255, blank=True, default="")
    viewed_at = models.DateTimeField(null=True, blank=True, db_index=True)
    view_count = models.PositiveIntegerField(default=0)
    is_favorite = models.BooleanField(default=False, db_index=True)
    created_at = models.DateTimeField(auto_now_add=True, db_index=True)

    class Meta:
        ordering = ["-created_at", "-id"]


class PhotoSourceFile(models.Model):
    path = models.CharField(max_length=1024, unique=True)
    signature = models.CharField(max_length=80)
    status = models.CharField(max_length=16)

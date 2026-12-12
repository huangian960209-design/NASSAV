import uuid

from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [("nassav", "0035_video_insights")]
    operations = [
        migrations.CreateModel(
            name="Photo",
            fields=[
                (
                    "id",
                    models.UUIDField(
                        primary_key=True,
                        default=uuid.uuid4,
                        editable=False,
                        serialize=False,
                    ),
                ),
                ("title", models.CharField(max_length=255)),
                ("filename", models.CharField(max_length=255)),
                ("format", models.CharField(max_length=8)),
                ("width", models.PositiveIntegerField()),
                ("height", models.PositiveIntegerField()),
                ("size", models.PositiveBigIntegerField()),
                ("tags", models.JSONField(default=list)),
                ("albums", models.JSONField(default=list)),
                ("sha256", models.CharField(max_length=64, unique=True)),
                ("source_path", models.TextField(blank=True, default="")),
                (
                    "source_signature",
                    models.CharField(max_length=80, blank=True, default=""),
                ),
                ("source_url", models.URLField(blank=True, default="")),
                (
                    "source_account",
                    models.CharField(max_length=255, blank=True, default=""),
                ),
                ("viewed_at", models.DateTimeField(null=True, blank=True)),
                ("view_count", models.PositiveIntegerField(default=0)),
                ("is_favorite", models.BooleanField(default=False)),
                ("created_at", models.DateTimeField(auto_now_add=True, db_index=True)),
            ],
            options={"ordering": ["-created_at", "-id"]},
        ),
        migrations.CreateModel(
            name="PhotoSourceFile",
            fields=[
                (
                    "id",
                    models.BigAutoField(
                        auto_created=True,
                        primary_key=True,
                        serialize=False,
                        verbose_name="ID",
                    ),
                ),
                ("path", models.CharField(max_length=1024, unique=True)),
                ("signature", models.CharField(max_length=80)),
                ("status", models.CharField(max_length=16)),
            ],
        ),
    ]

from django.db import migrations, models
import django.db.models.deletion
import django.utils.timezone


class Migration(migrations.Migration):
    dependencies = [
        ("nassav", "0023_avresource_playback_progress"),
    ]

    operations = [
        migrations.CreateModel(
            name="ResourceCollection",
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
                ("name", models.CharField(db_index=True, max_length=120, unique=True)),
                ("description", models.TextField(blank=True, default="")),
                ("sort_order", models.PositiveIntegerField(db_index=True, default=0)),
                ("created_at", models.DateTimeField(default=django.utils.timezone.now)),
                ("updated_at", models.DateTimeField(auto_now=True)),
            ],
            options={
                "db_table": "nassav_resource_collection",
                "ordering": ["sort_order", "name"],
            },
        ),
        migrations.CreateModel(
            name="ResourceCollectionItem",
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
                ("position", models.PositiveIntegerField(db_index=True, default=0)),
                ("added_at", models.DateTimeField(default=django.utils.timezone.now)),
                (
                    "collection",
                    models.ForeignKey(
                        on_delete=django.db.models.deletion.CASCADE,
                        related_name="items",
                        to="nassav.resourcecollection",
                    ),
                ),
                (
                    "resource",
                    models.ForeignKey(
                        on_delete=django.db.models.deletion.CASCADE,
                        related_name="collection_items",
                        to="nassav.avresource",
                    ),
                ),
            ],
            options={
                "db_table": "nassav_resource_collection_item",
                "ordering": ["position", "added_at"],
            },
        ),
        migrations.AddConstraint(
            model_name="resourcecollectionitem",
            constraint=models.UniqueConstraint(
                fields=("collection", "resource"),
                name="nassav_rescoll_item_uniq",
            ),
        ),
    ]

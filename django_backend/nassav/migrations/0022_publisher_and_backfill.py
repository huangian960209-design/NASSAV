from django.db import migrations, models


def backfill_publishers_from_metadata(apps, schema_editor):
    AVResource = apps.get_model("nassav", "AVResource")
    Publisher = apps.get_model("nassav", "Publisher")

    for resource in AVResource.objects.all().iterator():
        metadata = resource.metadata if isinstance(resource.metadata, dict) else {}
        label = str(metadata.get("label") or "").strip()
        if not label:
            continue
        publisher, _ = Publisher.objects.get_or_create(name=label)
        resource.publishers.add(publisher)


class Migration(migrations.Migration):
    dependencies = [
        ("nassav", "0021_avresource_rating_user_note"),
    ]

    operations = [
        migrations.CreateModel(
            name="Publisher",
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
                ("name", models.CharField(db_index=True, max_length=200, unique=True)),
            ],
            options={
                "db_table": "nassav_publisher",
                "ordering": ["name"],
            },
        ),
        migrations.AddField(
            model_name="avresource",
            name="publishers",
            field=models.ManyToManyField(
                blank=True, related_name="resources", to="nassav.publisher"
            ),
        ),
        migrations.RunPython(
            backfill_publishers_from_metadata,
            migrations.RunPython.noop,
        ),
    ]

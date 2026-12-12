from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [
        ("nassav", "0029_backfill_actor_cups"),
    ]

    operations = [
        migrations.AddField(
            model_name="resourcecollectionitem",
            name="clip_start",
            field=models.FloatField(blank=True, null=True),
        ),
        migrations.AddField(
            model_name="resourcecollectionitem",
            name="clip_end",
            field=models.FloatField(blank=True, null=True),
        ),
        migrations.AddField(
            model_name="resourcecollectionitem",
            name="clip_key",
            field=models.CharField(blank=True, default="", max_length=64),
        ),
        migrations.RemoveConstraint(
            model_name="resourcecollectionitem",
            name="nassav_rescoll_item_uniq",
        ),
        migrations.AddConstraint(
            model_name="resourcecollectionitem",
            constraint=models.UniqueConstraint(
                fields=("collection", "resource", "clip_key"),
                name="nassav_rescoll_item_clip_uniq",
            ),
        ),
    ]

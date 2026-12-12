from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [
        ("nassav", "0032_alter_xvideo_cover_source"),
    ]

    operations = [
        migrations.AlterField(
            model_name="resourcecollectionitem",
            name="resource",
            field=models.ForeignKey(
                blank=True,
                null=True,
                on_delete=models.deletion.CASCADE,
                related_name="collection_items",
                to="nassav.avresource",
            ),
        ),
        migrations.AddField(
            model_name="resourcecollectionitem",
            name="x_video",
            field=models.ForeignKey(
                blank=True,
                null=True,
                on_delete=models.deletion.CASCADE,
                related_name="collection_items",
                to="nassav.xvideo",
            ),
        ),
        migrations.AddConstraint(
            model_name="resourcecollectionitem",
            constraint=models.UniqueConstraint(
                fields=("collection", "x_video", "clip_key"),
                name="nassav_rescoll_item_x_clip_uniq",
            ),
        ),
        migrations.AddConstraint(
            model_name="resourcecollectionitem",
            constraint=models.CheckConstraint(
                condition=models.Q(resource__isnull=False, x_video__isnull=True)
                | models.Q(resource__isnull=True, x_video__isnull=False),
                name="nassav_rescoll_item_one_target",
            ),
        ),
    ]

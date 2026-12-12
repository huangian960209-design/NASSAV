from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [
        ("nassav", "0022_publisher_and_backfill"),
    ]

    operations = [
        migrations.AddField(
            model_name="avresource",
            name="playback_position_seconds",
            field=models.PositiveIntegerField(
                default=0,
                help_text="上次播放进度（秒）",
            ),
        ),
        migrations.AddField(
            model_name="avresource",
            name="watch_count",
            field=models.PositiveIntegerField(
                default=0,
                help_text="开始播放次数累计",
            ),
        ),
        migrations.AddField(
            model_name="avresource",
            name="last_watched_at",
            field=models.DateTimeField(
                blank=True,
                db_index=True,
                help_text="最近一次播放时间",
                null=True,
            ),
        ),
    ]

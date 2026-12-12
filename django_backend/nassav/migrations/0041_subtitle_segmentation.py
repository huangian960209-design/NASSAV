from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [("nassav", "0040_subtitle_quality_report")]
    operations = [
        migrations.AddField(
            model_name="subtitlejob",
            name="segmentation",
            field=models.JSONField(default=dict),
        ),
        migrations.AddField(
            model_name="subtitlejob",
            name="operation",
            field=models.CharField(default="generate", max_length=16),
        ),
    ]

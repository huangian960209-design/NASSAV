from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [("nassav", "0041_subtitle_segmentation")]
    operations = [
        migrations.AddField(
            model_name="subtitlejob",
            name="languages",
            field=models.JSONField(default=list),
        )
    ]

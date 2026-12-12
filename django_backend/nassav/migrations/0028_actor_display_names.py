from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [
        ("nassav", "0027_actor_profile"),
    ]

    operations = [
        migrations.AddField(
            model_name="actor",
            name="name_zh",
            field=models.CharField(
                blank=True, default="", help_text="中文名", max_length=80
            ),
        ),
        migrations.AddField(
            model_name="actor",
            name="name_en",
            field=models.CharField(
                blank=True, default="", help_text="英文名", max_length=80
            ),
        ),
    ]

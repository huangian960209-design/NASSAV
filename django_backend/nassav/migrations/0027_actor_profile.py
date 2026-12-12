from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [
        ("nassav", "0026_avresource_region_db_default"),
    ]

    operations = [
        migrations.AddField(
            model_name="actor",
            name="birthday",
            field=models.DateField(
                blank=True, help_text="生日，年齡與星座由此計算", null=True
            ),
        ),
        migrations.AddField(
            model_name="actor",
            name="height_cm",
            field=models.PositiveSmallIntegerField(
                blank=True, help_text="身長（公分）", null=True
            ),
        ),
        migrations.AddField(
            model_name="actor",
            name="bust_cm",
            field=models.PositiveSmallIntegerField(
                blank=True, help_text="胸圍（公分）", null=True
            ),
        ),
        migrations.AddField(
            model_name="actor",
            name="waist_cm",
            field=models.PositiveSmallIntegerField(
                blank=True, help_text="腰圍（公分）", null=True
            ),
        ),
        migrations.AddField(
            model_name="actor",
            name="hip_cm",
            field=models.PositiveSmallIntegerField(
                blank=True, help_text="臀圍（公分）", null=True
            ),
        ),
        migrations.AddField(
            model_name="actor",
            name="cup_size",
            field=models.CharField(
                blank=True, default="", help_text="罩杯", max_length=8
            ),
        ),
        migrations.AddField(
            model_name="actor",
            name="catalog_work_count",
            field=models.PositiveIntegerField(
                blank=True, help_text="手動收錄的作品數", null=True
            ),
        ),
        migrations.AddField(
            model_name="actor",
            name="catalog_photo_count",
            field=models.PositiveIntegerField(
                blank=True, help_text="手動收錄的寫真數", null=True
            ),
        ),
    ]

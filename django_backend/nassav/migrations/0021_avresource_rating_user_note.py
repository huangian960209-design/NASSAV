from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [
        ("nassav", "0020_increase_translated_title_length"),
    ]

    operations = [
        migrations.AddField(
            model_name="avresource",
            name="rating",
            field=models.PositiveSmallIntegerField(
                db_index=True,
                default=0,
                help_text="用户评价（0 表示未评，1–4 星）",
            ),
        ),
        migrations.AddField(
            model_name="avresource",
            name="user_note",
            field=models.TextField(
                blank=True,
                default="",
                help_text="用户备注，支持 [12:34] 形式的时间戳",
            ),
        ),
    ]

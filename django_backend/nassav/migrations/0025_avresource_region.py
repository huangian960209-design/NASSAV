from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [
        ("nassav", "0024_resource_collection"),
    ]

    operations = [
        migrations.AddField(
            model_name="avresource",
            name="region",
            field=models.CharField(
                blank=True,
                db_index=True,
                default="",
                help_text="用户手动填写的地区",
                max_length=64,
            ),
        ),
    ]

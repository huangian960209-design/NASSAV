from django.db import migrations


class Migration(migrations.Migration):
    dependencies = [
        ("nassav", "0028_actor_display_names"),
    ]

    operations = [
        migrations.RunPython(migrations.RunPython.noop, migrations.RunPython.noop),
    ]

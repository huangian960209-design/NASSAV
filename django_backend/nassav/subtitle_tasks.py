"""Registered through nassav.tasks; use the existing default worker queue."""

from celery import shared_task


@shared_task(name="nassav.tasks.generate_subtitles_task", ignore_result=True)
def generate_subtitles_task(target, attempt):
    from .subtitles.service import run

    run(target, attempt)

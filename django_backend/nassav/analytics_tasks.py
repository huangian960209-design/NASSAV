"""Background maintenance entry point shared by source and packaged backends."""

from celery import shared_task


@shared_task(name='nassav.tasks.maintain_analytics_task')
def maintain_analytics_task():
    from .analytics_service import maintain_analytics

    return maintain_analytics()

"""Durable job transitions and single-flight ownership for one media target."""

import uuid
import time
from datetime import timedelta

from django.db import transaction
from django.utils import timezone

from nassav.subtitle_models import SubtitleJob

from .engine import SubtitleCancelled, UAVEngine
from .files import media_path

ACTIVE = ("queued", "running", "cancelling")


def recover_stale(target):
    # Cancellation allows 30s cooperative shutdown plus 15s process-tree cleanup.
    # A worker lost during shutdown cannot publish its terminal state.
    SubtitleJob.objects.filter(
        target=target,
        state="cancelling",
        updated_at__lt=timezone.now() - timedelta(seconds=60),
    ).update(state="cancelled", stage="cancelled", error="", updated_at=timezone.now())
    # A crashed API before enqueue or a lost worker must not block retry forever.
    SubtitleJob.objects.filter(
        target=target,
        state="running",
        updated_at__lt=timezone.now() - timedelta(minutes=10),
    ).update(
        state="failed",
        stage="interrupted",
        error="字幕工作已中斷，可重新產生",
        updated_at=timezone.now(),
    )
    SubtitleJob.objects.filter(
        target=target,
        state="queued",
        updated_at__lt=timezone.now() - timedelta(days=1),
    ).update(
        state="failed",
        stage="interrupted",
        error="字幕佇列逾時，可重新產生",
        updated_at=timezone.now(),
    )


def serialize(job):
    if not job:
        return None
    return {
        "attempt": str(job.attempt),
        "state": job.state,
        "mode": job.mode,
        "quality": job.quality,
        "translation": job.translation,
        "context": job.context,
        "refine": job.refine,
        "rerecognize": job.rerecognize,
        "segmentation": job.segmentation,
        "operation": job.operation,
        "languages": job.languages,
        "quality_report": job.quality_report,
        "stage": job.stage,
        "progress": job.progress,
        "error": job.error,
        "no_speech": job.no_speech,
    }


def enqueue(
    target,
    mode,
    quality,
    translation="local",
    context=True,
    refine=False,
    rerecognize=False,
    segmentation=None,
    operation="generate",
    languages=None,
):
    from nassav.subtitle_tasks import generate_subtitles_task

    from .catalog import MODELS
    from dataclasses import asdict
    from .segmentation import SegmentationSettings
    from .pipeline import OPERATIONS

    segmentation = asdict(SegmentationSettings.parse(segmentation))
    if operation not in OPERATIONS:
        raise ValueError("字幕重新處理操作無效")
    if languages is not None and (
        not isinstance(languages, list)
        or not languages
        or len(languages) > 3
        or any(
            not isinstance(v, str) or v not in ("ja", "en", "zh-TW") for v in languages
        )
    ):
        raise ValueError("請選擇有效字幕語言")
    languages = list(
        dict.fromkeys(
            languages
            or (
                ["ja"]
                if operation
                in (
                    "resegment",
                    "segment_only",
                    "entities",
                    "punctuate",
                    "reflow",
                    "realign",
                    "optimize",
                    "restore",
                )
                else []
            )
        )
    )
    if operation in (
        "resegment",
        "segment_only",
        "entities",
        "punctuate",
        "reflow",
        "realign",
        "optimize",
        "restore",
    ):
        refine, rerecognize, translation = False, False, "local"
    if operation == "segment_only":
        mode, refine, rerecognize = "ja", False, False
    if operation == "retranslate" and mode == "ja":
        raise ValueError("重新翻譯需要選擇翻譯輸出語言")

    preparing = (
        target.startswith("model:")
        and mode == "prepare"
        and target == f"model:{quality}"
        and quality in MODELS
    )
    if translation not in ("local", "hy-mt3", "hy-mt3-7b") or not all(
        isinstance(flag, bool) for flag in (context, refine, rerecognize)
    ):
        raise ValueError("翻譯模型或上下文設定無效")
    if refine and (translation == "local" or mode == "ja"):
        raise ValueError("二次校正需要選擇 Hy-MT3 翻譯模型及翻譯輸出")

    if not preparing and (
        mode not in ("ja", "en", "zh", "all")
        or quality
        not in (
            "auto",
            "fast",
            "balanced",
            "quality",
            "extreme",
        )
    ):
        raise ValueError("字幕模式或辨識品質無效")
    recover_stale(target)
    with transaction.atomic():
        job, created = SubtitleJob.objects.get_or_create(target=target)
        job = SubtitleJob.objects.select_for_update().get(pk=target)
        if not created and job.state in ACTIVE:
            return job
        job.attempt = uuid.uuid4()
        job.state = job.stage = "queued"
        job.mode, job.quality = mode, quality
        job.translation, job.context = translation, context
        job.refine, job.rerecognize = refine, rerecognize
        job.segmentation, job.operation = segmentation, operation
        job.languages = languages
        job.quality_report = {}
        job.progress, job.error, job.no_speech = None, "", False
        job.updated_at = timezone.now()
        job.save()
        attempt = str(job.attempt)

        def dispatch():
            try:
                generate_subtitles_task.apply_async(args=(target, attempt))
            except Exception:
                SubtitleJob.objects.filter(
                    target=target, attempt=attempt, state="queued"
                ).update(
                    state="failed",
                    error="無法加入字幕佇列，請確認背景服務後重試",
                    updated_at=timezone.now(),
                )

        transaction.on_commit(dispatch)
    job.refresh_from_db()
    return job


def cancel(target):
    # Queued deliveries may still arrive; the worker can claim only queued state.
    SubtitleJob.objects.filter(target=target, state="queued").update(
        state="cancelled", stage="cancelled", updated_at=timezone.now()
    )
    SubtitleJob.objects.filter(target=target, state="running").update(
        state="cancelling", updated_at=timezone.now()
    )


def run(target, attempt, engine=None):
    owned = SubtitleJob.objects.filter(target=target, attempt=attempt)
    if not owned.filter(state="queued").update(
        state="running", stage="starting", updated_at=timezone.now()
    ):
        return
    job = owned.get()
    journal = None
    progress_metrics = {"updates": 0, "rows": 0, "seconds": 0.0}

    def cancelled():
        return not owned.filter(state="running").exists()

    def progress(stage, percent):
        began = time.perf_counter()
        if percent is not None:
            percent = max(0, min(100, int(percent)))
        rows = owned.filter(state="running").update(
            stage=str(stage)[:64], progress=percent, updated_at=timezone.now()
        )
        progress_metrics["updates"] += 1
        progress_metrics["rows"] += rows
        progress_metrics["seconds"] += time.perf_counter() - began

    try:
        from pathlib import Path
        from .engine import configuration

        preparing = target.startswith("model:")
        video = (
            Path(configuration()["data"]) / ".model"
            if preparing
            else media_path(target)[1]
        )
        from .files import LANGUAGES, sidecar
        from .pipeline import digest

        # Only replace a stored mirror when it still matches the previous source.
        mirrors = {}
        if not preparing:
            from .versions import record, begin, location
            from .files import existing_sidecar
            from .postprocess import cache_path

            journal = begin(
                video,
                configuration()["data"],
                [
                    *[
                        sidecar(video, lang, legacy=legacy)
                        for lang in LANGUAGES
                        for legacy in (True, False)
                    ],
                    video.with_suffix(".uav-subtitles.json"),
                    cache_path(video, configuration()["data"]),
                    cache_path(video, configuration()["data"]).with_suffix(
                        ".history.json"
                    ),
                    location(video, configuration()["data"]) / "index.json",
                ],
            )

            record(
                video,
                configuration()["data"],
                {
                    language: existing_sidecar(video, language)
                    for language in LANGUAGES
                    if existing_sidecar(video, language).is_file()
                },
                "before-" + job.operation,
                "existing",
            )
            for language in LANGUAGES:
                source = sidecar(video, language, legacy=True)
                destination = sidecar(video, language)
                mirrors[language] = (
                    source != destination
                    and source.is_file()
                    and destination.is_file()
                    and digest(source) == digest(destination)
                )
        selected_engine = engine or UAVEngine(
            translation=job.translation,
            context=job.context,
            refine=job.refine,
            rerecognize=job.rerecognize,
            prepare_model=job.quality if preparing else None,
            segmentation=job.segmentation,
            operation=job.operation,
            languages=job.languages,
        )
        result = selected_engine.generate(
            video, job.mode, job.quality, progress, cancelled
        )
        performance = result.get("asr", {}).get("performance")
        if isinstance(performance, dict):
            performance["worker_progress"] = progress_metrics
        if result.get("error"):
            owned.filter(state="running").update(
                state="failed",
                stage="failed",
                error=str(result["error"])[:500],
                quality_report={"asr": result["asr"]} if "asr" in result else {},
                updated_at=timezone.now(),
            )
            return
        if cancelled():
            raise SubtitleCancelled()
        from django.conf import settings

        if not preparing and getattr(settings, "SUBTITLE_DIR", None):
            import shutil

            from .files import LANGUAGES, parse_srt, read_srt, sidecar

            for language in LANGUAGES:
                source = sidecar(video, language, legacy=True)
                destination = sidecar(video, language)
                if source.is_file() and (
                    not destination.exists() or mirrors.get(language)
                ):
                    parse_srt(read_srt(source))
                    destination.parent.mkdir(parents=True, exist_ok=True)
                    import os
                    import tempfile

                    with tempfile.NamedTemporaryFile(
                        dir=destination.parent, delete=False
                    ) as handle:
                        temporary = Path(handle.name)
                    try:
                        shutil.copy2(source, temporary)
                        os.replace(temporary, destination)
                    finally:
                        temporary.unlink(missing_ok=True)
        if not preparing:
            record(
                video,
                configuration()["data"],
                {
                    language: existing_sidecar(video, language)
                    for language in LANGUAGES
                    if existing_sidecar(video, language).is_file()
                },
                job.operation,
                "system",
            )
        if journal is not None:
            journal.unlink(missing_ok=True)
        owned.filter(state="running").update(
            state="done",
            stage="done",
            progress=100,
            no_speech=bool(result.get("no_speech")),
            quality_report={
                key: result[key]
                for key in (
                    "repaired",
                    "examined",
                    "skipped_manual",
                    "timing",
                    "tracks",
                    "postprocessed",
                    "entity_candidates",
                    "entity_method",
                    "restored",
                    "asr",
                    "translation_cache",
                )
                if key in result
            },
            updated_at=timezone.now(),
        )
    except SubtitleCancelled:
        owned.filter(state__in=("running", "cancelling")).update(
            state="cancelled", stage="cancelled", updated_at=timezone.now()
        )
    except Exception:
        import logging

        logging.getLogger(__name__).exception("Subtitle job failed: %s", target)
        owned.filter(state__in=("running", "cancelling")).update(
            state="failed",
            stage="failed",
            error="模型準備失敗，請確認本機引擎、Ollama、網路與磁碟空間"
            if target.startswith("model:")
            else "只做智慧斷句失敗，請確認有效來源時間戳快取；可先執行智慧重新斷句或重新校準"
            if job.operation == "segment_only"
            else "字幕處理失敗，請確認本機引擎、模型與磁碟空間後重試",
            updated_at=timezone.now(),
        )
    finally:
        if journal is not None and journal.exists():
            from .versions import recover

            recover(video, configuration()["data"])

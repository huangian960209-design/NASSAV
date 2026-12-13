"""Standalone bridge executed by the isolated UAV interpreter, without Django."""

import argparse
import importlib
import json
import os
import tempfile
import time
import sys
from pathlib import Path


def native_data_path(path):
    """SentencePiece's Windows native file loader needs an ASCII model path."""
    path = path.resolve()
    path.mkdir(parents=True, exist_ok=True)
    if os.name != "nt" or str(path).isascii():
        return path
    import ctypes

    buffer = ctypes.create_unicode_buffer(32768)
    length = ctypes.windll.kernel32.GetShortPathNameW(str(path), buffer, len(buffer))
    if not length or length >= len(buffer) or not buffer.value.isascii():
        raise RuntimeError(
            "請將 NYXIA_SUBTITLE_DATA_DIR / NASSAV_SUBTITLE_DATA_DIR 設為不含非 ASCII 字元的目錄"
        )
    return Path(buffer.value)


def atomic_json(path, value, *, required=True):
    """Retry Windows sharing violations; optional progress must not abort AI work."""
    temporary = None
    try:
        with tempfile.NamedTemporaryFile(
            mode="w",
            encoding="utf-8",
            dir=path.parent,
            prefix=f".{path.stem}-",
            suffix=".tmp",
            delete=False,
        ) as handle:
            temporary = Path(handle.name)
            json.dump(value, handle)
        for attempt in range(10):
            try:
                os.replace(temporary, path)
                return True
            except PermissionError:
                if attempt == 9:
                    raise
                time.sleep(0.02)
    except OSError:
        if required:
            raise
        return False
    finally:
        if temporary is not None:
            temporary.unlink(missing_ok=True)


def install_uav_io_compatibility(engine=None):
    """Retry Windows file sharing failures in UAV and spawned translators."""
    if engine is None:
        engine = importlib.import_module("uav_downloader.subtitles.engine")
    original = getattr(engine, "_atomic_write_text")
    if getattr(original, "nassav_sharing_retry", False):
        return

    def write_text(destination, text):
        path = Path(destination)
        optional = path.name == "progress.json" and path.parent.name.startswith(
            "uav-translation-worker-"
        )
        for attempt in range(20):
            try:
                return original(destination, text)
            except OSError as exc:
                cause = getattr(exc, "cause", None) or exc.__cause__ or exc
                sharing = isinstance(cause, PermissionError) or getattr(
                    cause, "winerror", None
                ) in (5, 32, 33)
                if not sharing:
                    raise
                if attempt == 19:
                    if optional:
                        return None
                    raise
                time.sleep(0.025)

    setattr(write_text, "nassav_sharing_retry", True)
    setattr(engine, "_atomic_write_text", write_text)
    original_copy = getattr(engine, "_atomic_copy", None)
    if original_copy is not None:

        def copy(source, destination):
            # SRT publication is required: retry transient readers, never skip it.
            for attempt in range(20):
                try:
                    return original_copy(source, destination)
                except OSError as exc:
                    cause = getattr(exc, "cause", None) or exc.__cause__ or exc
                    sharing = isinstance(cause, PermissionError) or getattr(
                        cause, "winerror", None
                    ) in (5, 32, 33)
                    if not sharing or attempt == 19:
                        raise
                    time.sleep(0.1)

        setattr(engine, "_atomic_copy", copy)


def install_workspace(engine, work):
    """Keep upstream audio/ASR scratch inside the configured job workspace."""

    def workspace(video_path):
        del video_path
        return tempfile.TemporaryDirectory(prefix="uav-subtitle-", dir=work)

    setattr(engine, "_destination_workspace", workspace)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--probe", action="store_true")
    parser.add_argument("--video")
    parser.add_argument("--work")
    parser.add_argument("--data")
    parser.add_argument(
        "--translation", choices=("local", "hy-mt3", "hy-mt3-7b"), default="local"
    )
    parser.add_argument("--refine", choices=("yes", "no"), default="no")
    parser.add_argument("--rerecognize", choices=("yes", "no"), default="no")
    parser.add_argument("--prepare-model")
    parser.add_argument(
        "--model-lifecycle",
        choices=("shared", "release", "dynamic"),
        default=os.environ.get("NYXIA_SUBTITLE_MODEL_LIFECYCLE")
        or os.environ.get("NASSAV_SUBTITLE_MODEL_LIFECYCLE", "dynamic"),
    )
    parser.add_argument(
        "--asr-backend",
        choices=("auto", "cpu", "cuda"),
        default=os.environ.get("NYXIA_ASR_BACKEND")
        or os.environ.get("NASSAV_ASR_BACKEND", "auto"),
    )
    parser.add_argument(
        "--cuda-runtime",
        default=os.environ.get("NYXIA_ASR_CUDA_RUNTIME")
        or os.environ.get("NASSAV_ASR_CUDA_RUNTIME", ""),
    )
    parser.add_argument("--segmentation", default="{}")
    parser.add_argument("--languages", default="[]")
    parser.add_argument(
        "--operation",
        choices=(
            "generate",
            "resegment",
            "segment_only",
            "entities",
            "punctuate",
            "reflow",
            "realign",
            "retranslate",
            "regenerate",
            "optimize",
            "restore",
        ),
        default="generate",
    )
    parser.add_argument("--context", choices=("yes", "no"), default="yes")
    parser.add_argument("--mode", choices=("ja", "en", "zh", "all"), default="all")
    parser.add_argument(
        "--quality",
        choices=(
            "auto",
            "fast",
            "balanced",
            "quality",
            "extreme",
            "hy-mt3",
            "hy-mt3-7b",
        ),
        default="auto",
    )
    args = parser.parse_args()
    # Keep upstream preferences/models separate from any installed UAV app.
    if args.data:
        paths = importlib.import_module("uav_downloader.core.paths")

        data = native_data_path(Path(args.data))
        setattr(paths, "product_data_dir", lambda *a, **kw: data)

    config = importlib.import_module("uav_downloader.core.config")
    engine = importlib.import_module("uav_downloader.subtitles.engine")
    install_uav_io_compatibility(engine)
    settings = importlib.import_module("uav_downloader.subtitles.settings")
    sys.path.insert(0, str(Path(__file__).resolve().parents[2]))
    assets = importlib.import_module("nassav.subtitles.assets")
    assets.install_asset_digests(engine)
    advanced = importlib.import_module("nassav.subtitles.advanced")
    advanced.install_large_profile(engine)
    recognition = importlib.import_module("nassav.subtitles.recognition")
    recognition.install_whisper_timing_compatibility(engine)

    if args.probe:
        if not callable(engine.generate_subtitles):
            raise RuntimeError("Unsupported subtitle engine")
        print(json.dumps({"ready": True}))
        return
    if not args.work or (not args.video and not args.prepare_model) or not args.data:
        parser.error("--work, --video and --data are required")
    work = Path(args.work)
    install_workspace(engine, native_data_path(work))
    setattr(config, "get_recognition_quality", lambda: args.quality)
    # Explicitly select local translation, even if the operator uses UAV separately.
    setattr(
        settings, "get_translation_settings", lambda: settings.TranslationSettings()
    )

    def progress(stage, percent):
        recorder = getattr(engine, "_nassav_asr_performance", None)
        if recorder:
            with recorder.measure("runner_progress_write"):
                published = atomic_json(
                    work / "progress.json",
                    {"stage": str(stage)[:64], "progress": percent},
                    required=False,
                )
            recorder.progress(stage, percent, published)
        else:
            atomic_json(
                work / "progress.json",
                {"stage": str(stage)[:64], "progress": percent},
                required=False,
            )

    def cancelled():
        return (work / "cancel").exists()

    if args.prepare_model:
        catalog = importlib.import_module("nassav.subtitles.catalog")
        catalog.prepare_model(engine, args.prepare_model, progress, cancelled)
        atomic_json(work / "result.json", {"no_speech": False})
        return

    backend_module = importlib.import_module("nassav.subtitles.asr_backend")
    postprocess = importlib.import_module("nassav.subtitles.postprocess")
    backend = backend_module.ASRBackend(
        Path(args.data),
        "cpu"
        if args.operation in postprocess.POSTPROCESS or args.operation == "retranslate"
        else args.asr_backend,
        args.cuda_runtime,
        lifecycle=args.model_lifecycle,
    )
    backend.install(engine)
    diagnostics = importlib.import_module("nassav.subtitles.diagnostics")
    diagnostics.install_asr_performance(engine, backend, progress)
    import atexit

    def save_diagnostics():
        atomic_json(work / "asr-diagnostics.json", backend.report(), required=False)

    atexit.register(save_diagnostics)
    recovery = importlib.import_module("nassav.subtitles.recognition_recovery")
    recovery.install_whisper_batch_recovery(engine, Path(args.data))
    video = str(native_data_path(Path(args.video).parent) / Path(args.video).name)
    pipeline_module = importlib.import_module("nassav.subtitles.pipeline")
    pipeline = pipeline_module.TimingPipeline(
        engine,
        video,
        Path(args.data),
        json.loads(args.segmentation),
        args.operation,
        progress,
        cancelled,
    )
    if args.operation == "entities":
        entities = importlib.import_module("nassav.subtitles.entities")
        try:
            result = entities.recognize_entities(
                engine, video, Path(args.data), progress, cancelled, backend=backend
            )
        except ValueError as exc:
            result = {"error": str(exc)}
        atomic_json(work / "result.json", result)
        return
    if args.operation in postprocess.POSTPROCESS:
        try:
            result = postprocess.run_postprocess(
                pipeline, json.loads(args.languages) or ["ja"]
            )
        except ValueError as exc:
            atomic_json(work / "result.json", {"error": str(exc)})
            return
        atomic_json(work / "result.json", result)
        return
    languages = json.loads(args.languages)
    snapshot_languages = (
        languages
        or {"ja": ["ja"], "en": ["en"], "zh": ["zh-TW"], "all": ["ja", "en", "zh-TW"]}[
            args.mode
        ]
    )
    initial_paths = engine.subtitle_paths(video)
    initial_tracks = {
        language: pipeline_module.digest(initial_paths[language])
        for language in snapshot_languages
        if Path(initial_paths[language]).is_file()
    }
    revision = (
        postprocess.capture_revision(engine, video, Path(args.data), snapshot_languages)
        if args.operation in ("retranslate", "regenerate")
        else None
    )
    try:
        pipeline.prepare()
    except ValueError as exc:
        atomic_json(work / "result.json", {"error": str(exc)})
        return
    # Keep the Japanese source even for translated-only output and future retranslation.
    source_result = (
        None
        if args.operation == "retranslate"
        else engine.generate_subtitles(
            video,
            "ja",
            progress_callback=lambda stage, percent: (
                progress(stage, percent) if stage != "done" else None
            ),
            cancel_check=lambda: (work / "cancel").exists(),
        )
    )
    if source_result is not None and source_result.no_speech:
        atomic_json(work / "result.json", {"no_speech": True, "asr": backend.report()})
        return
    generated = {
        str(Path(path).resolve()) for path in getattr(source_result, "generated", ())
    }
    source_records = list(pipeline.records)
    repair = (
        advanced.repair_japanese(engine, video, progress, cancelled)
        if args.rerecognize == "yes" and args.operation != "retranslate"
        else {}
    )
    # Local repair also invokes ASR; its clip-relative records are not main-video evidence.
    pipeline.records = source_records
    if args.operation != "retranslate":
        pipeline.segment()
    if args.translation in ("hy-mt3", "hy-mt3-7b") and args.mode != "ja":
        translation = importlib.import_module("nassav.subtitles.translation")
        translation.install_translation(
            engine,
            settings,
            Path(args.data),
            args.context == "yes",
            model=translation.LARGE_MODEL
            if args.translation == "hy-mt3-7b"
            else translation.MODEL,
            refine=args.refine == "yes",
        )
        selected_languages = json.loads(args.languages)
        expected_calls = (
            len([lang for lang in selected_languages if lang != "ja"])
            if selected_languages
            else 2
            if args.mode == "all"
            else 1
        )
        backend.guard_translation(engine, cancelled, expected_calls=expected_calls)
    languages = json.loads(args.languages)
    modes = (
        [{"ja": "ja", "en": "en", "zh-TW": "zh"}[lang] for lang in languages]
        if languages
        else [args.mode]
    )
    timing = {}
    for output_mode in modes:
        result = engine.generate_subtitles(
            video,
            output_mode,
            progress_callback=lambda stage, percent: (
                progress(stage, percent) if stage != "done" else None
            ),
            cancel_check=cancelled,
        )
        generated.update(str(Path(path).resolve()) for path in result.generated)
        report = pipeline.validate(output_mode)
        timing.setdefault("tracks", {}).update(report["tracks"])
        timing["timing"] = report["timing"]
    backend.finish_translation()
    from nassav.subtitles.presentation import finish_cues

    for language in timing["tracks"]:
        if not pipeline_module.owned(engine, video, language):
            continue
        path = engine.subtitle_paths(video)[language]
        if (
            args.operation == "generate"
            and str(Path(path).resolve()) not in generated
            and initial_tracks.get(language) == pipeline_module.digest(path)
        ):
            # Current, unchanged tracks are already finished. Reflow followed by
            # punctuation cleanup is not generally idempotent; preserve existing
            # bytes instead of reformatting successful subtitles on a cache hit.
            continue
        cues = pipeline_module.cue_records(engine, path)
        engine._atomic_write_text(
            path, postprocess.render(engine, finish_cues(cues, pipeline.settings))
        )
        provenance_path = engine._subtitle_provenance_path(video)
        provenance = engine._load_subtitle_provenance(provenance_path)
        provenance["tracks"][language]["srt_sha256"] = pipeline_module.digest(path)
        engine._save_subtitle_provenance(provenance_path, provenance)
        if language == "ja" and pipeline.cache_path.is_file():
            cache = postprocess.load_bounded(pipeline.cache_path)
            cache = pipeline_module.bind_cache(cache, cues, pipeline.settings)
            cache["source_sha256"] = pipeline_module.digest(path)
            engine._atomic_write_text(
                str(pipeline.cache_path), json.dumps(cache, ensure_ascii=False)
            )
    postprocess.save_revision(engine, video, Path(args.data), revision)
    manifest_path = engine._subtitle_provenance_path(video)
    manifest = engine._load_subtitle_provenance(manifest_path)
    manifest["nassav_translation_settings"] = {
        "quality": args.quality,
        "translation": args.translation,
        "context": args.context == "yes",
        "refine": args.refine == "yes",
    }
    engine._save_subtitle_provenance(manifest_path, manifest)
    atomic_json(
        work / "result.json",
        {
            "no_speech": result.no_speech,
            **repair,
            **timing,
            "asr": backend.report(),
            "translation_cache": getattr(
                engine, "_nassav_translation_provider"
            ).report()
            if getattr(engine, "_nassav_translation_provider", None) is not None
            else {},
        },
    )


if __name__ == "__main__":
    main()
elif __name__ == "__mp_main__":
    # Windows multiprocessing re-imports this entry script in every child.
    install_uav_io_compatibility()

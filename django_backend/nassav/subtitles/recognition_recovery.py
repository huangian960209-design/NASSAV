"""Bounded native timestamp retry and verified per-window ASR checkpoints."""

import hashlib
import json
import logging
import os
import re
import tempfile
import wave
from pathlib import Path

from .recognition import bounded_final_end, stamp, without_zero_duration
from .checkpoints import VerifiedWindowStore, read_json

VERSION = "whisper-window-v1"
MAX_CACHE_BYTES = 32 * 1024 * 1024


def split_invalid_window(engine, infer, parser, audio, cancelled, *, depth=0):
    """Re-decode only rejected audio, at most two splits; never invent cue times.

    Native times are checked within each exact PCM slice before rebasing. A
    failed leaf fails the whole window, leaving previously verified windows intact.
    """
    engine._check_cancel(cancelled)
    try:
        with wave.open(str(audio), "rb") as source:
            params = source.getparams()
            frames = source.readframes(params.nframes)
    except (OSError, EOFError, wave.Error) as exc:
        raise engine.SubtitleError("Cannot read rejected ASR audio window") from exc
    if (
        depth >= 2
        or params.nchannels != 1
        or params.sampwidth != 2
        or params.framerate != 16000
        or params.comptype != "NONE"
        or params.nframes < 4 * params.framerate
        or len(frames) != params.nframes * 2
    ):
        raise engine.SubtitleError("Speech recognition runtime returned invalid timing")
    # Integral millisecond cut, avoiding a 1ms overlap after independent rounding.
    middle = (params.nframes // 32) * 16
    parts = []
    with tempfile.TemporaryDirectory(
        prefix="asr-timing-", dir=Path(audio).parent
    ) as folder:
        for index, (start, end) in enumerate(((0, middle), (middle, params.nframes))):
            engine._check_cancel(cancelled)
            path = Path(folder) / f"island-{index:05d}.wav"
            with wave.open(str(path), "wb") as destination:
                destination.setparams(params)
                destination.writeframes(frames[start * 2 : end * 2])
            duration = (end - start) / params.framerate
            payload = infer(path, duration)
            try:
                parser(payload, engine.SpeechIsland(0, duration), duration)
            except engine.SubtitleError:
                payload = split_invalid_window(
                    engine, infer, parser, path, cancelled, depth=depth + 1
                )
            raw_payload = payload
            payload = without_zero_duration(
                payload,
                duration,
                max_segments=engine.MAX_WHISPER_SEGMENTS_PER_ISLAND,
                max_text=engine.MAX_WHISPER_TEXT_CHARS,
            )
            payload = bounded_final_end(payload, duration)
            # The upstream parser allows up to 1s of native tail overrun. Its
            # emitted cue is bounded to the slice; preserve that same boundary
            # before adjoining the next slice, with raw evidence retained below.
            offset = round(start * 1000 / params.framerate)
            segments = []
            for item in payload["transcription"]:
                a, b = item["offsets"]["from"], item["offsets"]["to"]
                maximum = round(duration * 1000)
                if a >= maximum:
                    continue
                b = min(b, maximum)
                shifted: dict = dict(
                    item,
                    offsets={"from": a + offset, "to": b + offset},
                    timestamps={"from": stamp(a + offset), "to": stamp(b + offset)},
                )
                # Keep token evidence only when its native offsets are usable.
                tokens = item.get("tokens")
                if isinstance(tokens, list):
                    shifted["tokens"] = []
                    for token in tokens:
                        if not isinstance(token, dict):
                            shifted["tokens"] = []
                            break
                        text = token.get("text")
                        if isinstance(text, str) and text.startswith(("[_", "<|")):
                            continue
                        timing = token.get("offsets", {})
                        if not isinstance(timing, dict):
                            shifted["tokens"] = []
                            break
                        ta, tb = timing.get("from"), timing.get("to")
                        if (
                            type(ta) is not int
                            or type(tb) is not int
                            or not 0 <= ta <= tb <= maximum
                        ):
                            shifted["tokens"] = []
                            break
                        shifted["tokens"].append(
                            dict(
                                token,
                                offsets={"from": ta + offset, "to": tb + offset},
                                timestamps={
                                    "from": stamp(ta + offset),
                                    "to": stamp(tb + offset),
                                },
                            )
                        )
                segments.append(shifted)
            parts.append((raw_payload, segments))
    result = dict(
        parts[0][0],
        transcription=[s for _, items in parts for s in items],
        nassav_timing_recovery={
            "method": "pcm-subdivision-v1",
            "parts": [p for p, _ in parts],
        },
    )
    runtimes = [p.get("nassav_asr_runtime") for p, _ in parts]
    if all(isinstance(r, dict) and r.get("device") == "cuda" for r in runtimes):
        result["nassav_asr_runtime"] = {"device": "cuda"}
    else:
        result["nassav_asr_runtime"] = {"device": "cpu"}
    parser(
        result,
        engine.SpeechIsland(0, params.nframes / params.framerate),
        params.nframes / params.framerate,
    )
    return result


def install_whisper_batch_recovery(engine, data):
    original = engine._run_whisper_cli_batch
    if getattr(original, "nassav_window_recovery", False):
        return
    parser = engine._parse_whisper_cli_payload
    arguments = engine._whisper_cli_batch_args
    retrying = False
    capture = None
    store = VerifiedWindowStore(engine._atomic_write_text)

    def fingerprint(path):
        from .assets import install_asset_digests

        return install_asset_digests(engine).digest(path)

    process = getattr(engine, "_run_process", None)
    wait = getattr(engine, "_wait_for_process", None)
    if wait:

        def owned_wait(child, *values, **options):
            if capture is None or os.name != "nt":
                return wait(child, *values, **options)
            from .model_runtime import OwnedJob

            try:
                job = OwnedJob(child)
            except OSError:
                engine._terminate_process(child)
                raise
            try:
                return wait(child, *values, **options)
            finally:
                job.close()

        engine._wait_for_process = owned_wait
    if process:

        def incremental_process(command, log_path, *values, **options):
            observer = capture
            if (
                observer is None
                or Path(options.get("cwd") or ".").resolve() != observer[0]
            ):
                return process(command, log_path, *values, **options)
            scan = observer[1]
            scan(command, log_path, begin=True)
            heartbeat = options.get("heartbeat_callback")

            def notify():
                scan(command, log_path)
                if heartbeat:
                    heartbeat()

            try:
                return process(
                    command,
                    log_path,
                    *values,
                    **dict(options, heartbeat_callback=notify),
                )
            finally:
                # _run_process has stopped/reaped its child before returning/raising.
                scan(command, log_path, finished=True)

        engine._run_process = incremental_process

    def args(*values, **kwargs):
        command = arguments(*values, **kwargs)
        # Same model and audio; request native word-boundary segmentation.
        return command + ["-ml", "80", "-sow"] if retrying else command

    def batch(exe, model, work_dir, names, batch_index, cancelled, **kwargs):
        nonlocal retrying, capture
        paths, durations, payloads, keys = [], [], {}, []
        model_path = Path(model)
        model_stat = model_path.stat()
        exe_stat = Path(exe).stat()
        for index, name in enumerate(names):
            engine._check_cancel(cancelled)
            if not re.fullmatch(r"island-\d{5}\.wav", name):
                raise engine.SubtitleError("Unsafe ASR window name")
            audio = Path(work_dir) / name
            _, duration = engine._validate_pcm16_wav(str(audio))
            durations.append(duration)
            identity = [
                VERSION,
                str(model_path.resolve()),
                model_stat.st_size,
                model_stat.st_mtime_ns,
                exe_stat.st_size,
                exe_stat.st_mtime_ns,
                hashlib.sha256(audio.read_bytes()).hexdigest(),
            ]
            backend_identity = getattr(engine, "_nassav_asr_identity", None)
            cpu_identity = list(identity)
            legacy_key = hashlib.sha256(json.dumps(identity).encode()).hexdigest()
            if backend_identity:
                identity.append(backend_identity)
            old_key = hashlib.sha256(json.dumps(identity).encode()).hexdigest()
            command = arguments(exe, model, ["island-00000.wav"])
            decoder = [
                v for v in command if v not in (str(exe), str(model), "-ng", "-np")
            ]
            extra = ["checkpoint-v2", fingerprint(model), fingerprint(exe), decoder]
            identity += extra
            key = hashlib.sha256(json.dumps(identity).encode()).hexdigest()
            keys.append(key)
            path = Path(data) / "recognition-windows" / f"{key}.json"
            paths.append(path)
            candidates = [
                (path, key, False),
                (path.with_name(f"{old_key}.json"), old_key, True),
            ]
            if backend_identity and getattr(engine, "_nassav_reuse_cpu_cache", False):
                cpu_key = hashlib.sha256(
                    json.dumps(cpu_identity + extra).encode()
                ).hexdigest()
                candidates += [
                    (path.with_name(f"{legacy_key}.json"), legacy_key, True),
                    (path.with_name(f"{cpu_key}.json"), cpu_key, False),
                ]
            for candidate, candidate_key, legacy in candidates:
                try:
                    payload = store.load(candidate, candidate_key, legacy=legacy)
                    parser(payload, engine.SpeechIsland(0, duration), duration)
                    receipt = getattr(engine, "_nassav_cached_asr", None)
                    if receipt:
                        receipt(payload)
                    payloads[index] = payload
                    if candidate != path:
                        store.save(path, key, payload)
                    break
                except (OSError, ValueError, TypeError, engine.SubtitleError):
                    pass

        def save(index, payload):
            try:
                path = paths[index]
                store.save(path, keys[index], payload)
            except (OSError, ValueError):
                logging.getLogger(__name__).warning(
                    "ASR window checkpoint could not be saved"
                )

        pending = [index for index in range(len(names)) if index not in payloads]
        events = getattr(engine, "_nassav_checkpoint_events", [])
        events.append(
            {
                "phase": "checkpoint_plan",
                "windows": len(names),
                "hits": len(payloads),
                "pending": len(pending),
            }
        )
        saved = set()

        def scan(command, log_path, *, begin=False, finished=False):
            active_names = [
                command[i + 1] for i, value in enumerate(command[:-1]) if value == "-f"
            ]
            indices = [i for i in pending if names[i] in active_names]
            if begin:
                saved.clear()
                for i in indices:
                    (Path(work_dir) / (names[i] + ".json")).unlink(missing_ok=True)
                return
            receipt = getattr(engine, "_nassav_native_receipt", lambda *a: None)(
                command, log_path
            )
            if receipt is None:
                return
            for i in indices:
                if i in saved:
                    continue
                try:
                    payload = read_json(
                        Path(work_dir) / (names[i] + ".json"), running=not finished
                    )
                    parser(payload, engine.SpeechIsland(0, durations[i]), durations[i])
                    payload = dict(payload, nassav_asr_runtime=receipt)
                    store.save(paths[i], keys[i], payload)
                except (OSError, ValueError, TypeError, engine.SubtitleError):
                    continue
                payloads[i] = payload
                saved.add(i)
                events.append(
                    {
                        "phase": "checkpoint_save",
                        "window": names[i],
                        "device": receipt["device"],
                        "incremental": not finished,
                    }
                )

        callback = kwargs.get("progress_callback")
        cache_count = len(payloads)

        def verified_progress(stage, percent):
            if callback:
                if stage == "transcribe_ja":
                    if (
                        not getattr(engine, "_nassav_asr_decoding", True)
                        and not payloads
                    ):
                        callback("asr_loading", None)
                        return
                    percent = min(
                        99,
                        int(
                            (kwargs.get("completed_offset", 0) + len(payloads))
                            * 100
                            / max(1, kwargs.get("total_windows") or len(names))
                        ),
                    )
                callback(stage, percent)

        if callback and cache_count:
            completed = kwargs.get("completed_offset", 0) + cache_count
            callback(
                "transcribe_ja",
                min(
                    99,
                    int(
                        completed
                        * 100
                        / max(1, kwargs.get("total_windows") or len(names))
                    ),
                ),
            )
        if pending:
            capture = (Path(work_dir).resolve(), scan)
            try:
                generated = original(
                    exe,
                    model,
                    work_dir,
                    [names[i] for i in pending],
                    batch_index,
                    cancelled,
                    **dict(
                        kwargs,
                        completed_offset=kwargs.get("completed_offset", 0)
                        + cache_count,
                        progress_callback=verified_progress if callback else None,
                    ),
                )
            finally:
                capture = None
            if len(generated) != len(pending):
                raise engine.SubtitleError("ASR returned an invalid window count")
            invalid = []
            for index, payload in zip(pending, generated, strict=True):
                if index in saved:
                    # This exact native result already passed writer-closure,
                    # schema, timing and atomic checkpoint publication checks.
                    # Keep the captured value; do not validate/hash/fsync it twice.
                    returned = dict(payload)
                    returned.setdefault(
                        "nassav_asr_runtime", payloads[index].get("nassav_asr_runtime")
                    )
                    if returned != payloads[index]:
                        raise engine.SubtitleError(
                            "ASR result changed after checkpoint publication"
                        )
                    continue
                try:
                    parser(
                        payload,
                        engine.SpeechIsland(0, durations[index]),
                        durations[index],
                    )
                except engine.SubtitleError:
                    # Preserve the rejected native response before a bounded retry.
                    try:
                        rejection = hashlib.sha256(
                            json.dumps(
                                payload,
                                sort_keys=True,
                                ensure_ascii=False,
                                allow_nan=False,
                            ).encode()
                        ).hexdigest()
                        rejected = (
                            Path(data)
                            / "asr-window-errors"
                            / (keys[index] + "-" + rejection + ".json")
                        )
                        rejected.parent.mkdir(parents=True, exist_ok=True)
                        if not rejected.exists():
                            engine._atomic_write_text(
                                str(rejected),
                                json.dumps(
                                    payload, ensure_ascii=False, allow_nan=False
                                ),
                            )
                    except (OSError, ValueError):
                        logging.getLogger(__name__).warning(
                            "Could not retain rejected ASR window"
                        )
                    logging.getLogger(__name__).warning(
                        "Whisper timestamp validation failed for window %s (duration %.3fs); retrying only this window",
                        names[index],
                        durations[index],
                    )
                    invalid.append(index)
                    continue
                payloads[index] = payload
                save(index, payload)
            for index in invalid:
                engine._check_cancel(cancelled)
                callback = kwargs.get("progress_callback")
                if callback:
                    callback("retry_timing", None)
                retrying = True
                capture = (Path(work_dir).resolve(), scan)
                try:
                    retried = original(
                        exe,
                        model,
                        work_dir,
                        [names[index]],
                        batch_index,
                        cancelled,
                        **dict(
                            kwargs,
                            batch_audio_seconds=durations[index],
                            progress_callback=None,
                        ),
                    )
                finally:
                    retrying = False
                    capture = None
                if len(retried) != 1:
                    raise engine.SubtitleError("ASR returned an invalid retry count")
                payload = without_zero_duration(
                    retried[0],
                    durations[index],
                    max_segments=engine.MAX_WHISPER_SEGMENTS_PER_ISLAND,
                    max_text=engine.MAX_WHISPER_TEXT_CHARS,
                )
                try:
                    parser(
                        payload,
                        engine.SpeechIsland(0, durations[index]),
                        durations[index],
                    )
                except engine.SubtitleError:
                    # Full-window retry failed too. Re-decode exact smaller PCM
                    # slices instead of accepting/clamping invalid native times.
                    logging.getLogger(__name__).warning(
                        "Whisper retry still invalid for %s; subdividing only this window",
                        names[index],
                    )

                    def infer_slice(path, duration):
                        nonlocal retrying, capture
                        engine._check_cancel(cancelled)
                        retrying = True
                        capture = (path.parent.resolve(), lambda *a, **kw: None)
                        try:
                            result = original(
                                exe,
                                model,
                                str(path.parent),
                                [path.name],
                                batch_index,
                                cancelled,
                                batch_audio_seconds=duration,
                            )
                        finally:
                            retrying = False
                            capture = None
                        if len(result) != 1:
                            raise engine.SubtitleError(
                                "ASR returned an invalid retry count"
                            )
                        return result[0]

                    payload = split_invalid_window(
                        engine,
                        infer_slice,
                        parser,
                        Path(work_dir) / names[index],
                        cancelled,
                    )
                    events.append(
                        {"phase": "timing_subdivision", "window": names[index]}
                    )
                payloads[index] = payload
                save(index, payload)
        callback = kwargs.get("progress_callback")
        if callback:
            completed = kwargs.get("completed_offset", 0) + len(names)
            callback(
                "transcribe_ja",
                min(
                    99,
                    int(
                        completed
                        * 100
                        / max(1, kwargs.get("total_windows") or len(names))
                    ),
                ),
            )
        return [payloads[index] for index in range(len(names))]

    batch.nassav_window_recovery = True
    engine._whisper_cli_batch_args = args
    engine._run_whisper_cli_batch = batch

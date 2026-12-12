"""Authenticated subtitle discovery, import, generation and WebVTT transport."""

import os
import sys
import tempfile

from django.db import transaction
from django.http import HttpResponse
from rest_framework.exceptions import NotFound, ValidationError

from .api_utils import build_response
from .subtitle_models import SubtitleJob
from .subtitles import service
from .subtitles.engine import UAVEngine
from .subtitles.translation import LARGE_MODEL, model_identity
from .subtitles.files import (
    MAX_BYTES,
    media_path,
    parse_srt,
    read_srt,
    sidecar,
    to_vtt,
    tracks,
)
from .views import SchemaAPIView


def resolve(target):
    try:
        return media_path(target)
    except FileNotFoundError as exc:
        raise NotFound(str(exc)) from exc
    except ValueError as exc:
        raise ValidationError(str(exc)) from exc


class SubtitlesView(SchemaAPIView):
    def get(self, request, target):
        target, video = resolve(target)
        if request.query_params.get("playback_only") == "1":
            return build_response(
                200,
                "success",
                {
                    "target": target,
                    "tracks": tracks(video),
                    "job": None,
                    "engine_ready": False,
                    "hy_mt3_ready": False,
                    "hy_mt3_7b_ready": False,
                },
            )
        service.recover_stale(target)
        from .subtitles.management import inspect_management

        available_tracks = tracks(video)
        management = inspect_management(video, available_tracks)
        try:
            model_identity()
            hy_ready = True
        except Exception:
            hy_ready = False
        try:
            model_identity(LARGE_MODEL)
            hy_large_ready = True
        except Exception:
            hy_large_ready = False
        return build_response(
            200,
            "success",
            {
                "target": target,
                "tracks": available_tracks,
                "management": management,
                "job": service.serialize(SubtitleJob.objects.filter(pk=target).first()),
                "engine_ready": UAVEngine().available(),
                "hy_mt3_ready": hy_ready,
                "hy_mt3_7b_ready": hy_large_ready,
            },
        )

    def post(self, request, target):
        target, video = resolve(target)
        if not isinstance(request.data, dict):
            return build_response(400, "請提供字幕設定")
        if request.data.get("operation") in (
            "repair_versions",
            "restore_revision",
            "delete_revision",
        ):
            from .subtitles.versions import repair, restore, delete_revision

            with transaction.atomic():
                SubtitleJob.objects.get_or_create(
                    target=target, defaults={"state": "idle"}
                )
                job = SubtitleJob.objects.select_for_update().get(pk=target)
                if job.state in service.ACTIVE:
                    return build_response(409, "請先等待字幕工作完成")
                try:
                    revisions = (
                        repair(video)
                        if request.data["operation"] == "repair_versions"
                        else (
                            delete_revision
                            if request.data["operation"] == "delete_revision"
                            else restore
                        )(
                            video,
                            request.data.get("language"),
                            request.data.get("revision"),
                            request.data.get("expected_revision"),
                        )
                    )
                except (OSError, ValueError) as exc:
                    return build_response(400, str(exc))
            return build_response(200, "字幕版本紀錄已更新", revisions)
        if not UAVEngine().available():
            return build_response(
                503, "本機字幕引擎尚未安裝或設定，請依字幕文件設定後重試"
            )
        if (
            request.data.get("translation") in ("hy-mt3", "hy-mt3-7b")
            and request.data.get("operation")
            not in (
                "resegment",
                "segment_only",
                "entities",
                "punctuate",
                "reflow",
                "realign",
                "optimize",
                "restore",
            )
            and request.data.get("mode", "all") != "ja"
        ):
            try:
                model_identity(LARGE_MODEL) if request.data.get(
                    "translation"
                ) == "hy-mt3-7b" else model_identity()
            except Exception:
                return build_response(
                    503, "Hy-MT3 本機模型尚未就緒，請先啟動 Ollama 並安裝模型"
                )
        try:
            job = service.enqueue(
                target,
                request.data.get("mode", "all"),
                request.data.get("quality", "auto"),
                request.data.get("translation", "local"),
                request.data.get("context", True),
                request.data.get("refine", False),
                request.data.get("rerecognize", False),
                request.data.get("segmentation"),
                request.data.get("operation", "generate"),
                request.data.get("languages"),
            )
        except ValueError as exc:
            return build_response(400, str(exc))
        return build_response(202, "字幕工作已加入佇列", service.serialize(job))

    def delete(self, request, target):
        target, _ = resolve(target)
        service.cancel(target)
        return build_response(200, "已請求取消字幕工作")

    @transaction.atomic
    def put(self, request, target):
        target, video = resolve(target)
        if not isinstance(request.data, dict):
            return build_response(400, "請提供 language 和 srt")
        service.recover_stale(target)
        SubtitleJob.objects.get_or_create(target=target, defaults={"state": "idle"})
        job = SubtitleJob.objects.select_for_update().get(pk=target)
        if job.state in service.ACTIVE:
            return build_response(409, "請先取消字幕工作，再匯入字幕")
        temporary = None
        try:
            destination = sidecar(video, request.data.get("language", ""))
            destination.parent.mkdir(parents=True, exist_ok=True)
            text = request.data.get("srt")
            upload = request.FILES.get("file")
            if upload is not None:
                if upload.size > MAX_BYTES:
                    raise ValueError("字幕檔過大")
                try:
                    text = upload.read(MAX_BYTES + 1).decode("utf-8-sig")
                except UnicodeDecodeError as exc:
                    raise ValueError("請使用 UTF-8 編碼的 SRT") from exc
            if not isinstance(text, str):
                raise ValueError("請提供 SRT 文字")
            parse_srt(text)
            # Publish atomically without ever overwriting an existing sidecar.
            with tempfile.NamedTemporaryFile(
                mode="w",
                encoding="utf-8",
                dir=destination.parent,
                prefix=".nassav-subtitle-import-",
                delete=False,
            ) as handle:
                temporary = handle.name
                handle.write(text)
            if sys.platform == "win32":
                # Windows rename is atomic and refuses an existing destination.
                os.rename(temporary, destination)
            else:
                os.link(temporary, destination)
        except FileExistsError:
            return build_response(409, "此語言字幕已存在，已保留原檔")
        except ValueError as exc:
            return build_response(400, str(exc))
        except OSError:
            return build_response(500, "無法儲存字幕，請確認目錄權限")
        finally:
            if temporary and os.path.exists(temporary):
                os.unlink(temporary)
        return build_response(201, "字幕已匯入", {"tracks": tracks(video)})


class SubtitleTrackView(SchemaAPIView):
    def get(self, request, target, language):
        _, video = resolve(target)
        try:
            from .subtitles.files import existing_sidecar

            text = to_vtt(read_srt(existing_sidecar(video, language)))
        except (OSError, ValueError) as exc:
            raise NotFound("字幕不存在或格式無效") from exc
        response = HttpResponse(text, content_type="text/vtt; charset=utf-8")
        response["Cache-Control"] = "private, no-store"
        response["X-Content-Type-Options"] = "nosniff"
        return response


class SubtitleEntitiesView(SchemaAPIView):
    def get(self, request, target):
        from .subtitles.entities import load_entities
        from .subtitles.engine import configuration

        _, video = resolve(target)
        try:
            book = load_entities(video, configuration()["data"])
            import re
            import html
            from .subtitles.files import existing_sidecar

            occurrences = []
            for language in ("ja", "en", "zh-TW"):
                path = existing_sidecar(video, language)
                if not path.is_file():
                    continue
                for index, (timing, text) in enumerate(parse_srt(read_srt(path))):
                    text = html.unescape(text)
                    for person in book["characters"]:
                        names = {
                            person["name_ja"],
                            person["name_zh"],
                            person["name_en"],
                            *person["aliases"],
                        } - {""}
                        for name in names:
                            for match in re.finditer(re.escape(name), text):
                                if len(occurrences) < 10000:
                                    occurrences.append(
                                        {
                                            "id": person["id"],
                                            "language": language,
                                            "cue": index + 1,
                                            "timing": timing,
                                            "start": match.start(),
                                            "end": match.end(),
                                        }
                                    )
            book["occurrences"] = occurrences
            return build_response(200, "success", book)
        except (OSError, ValueError):
            return build_response(400, "人物詞庫無法讀取")

    @transaction.atomic
    def put(self, request, target):
        from .subtitles.entities import save_entities
        from .subtitles.engine import configuration

        target, video = resolve(target)
        SubtitleJob.objects.get_or_create(target=target, defaults={"state": "idle"})
        job = SubtitleJob.objects.select_for_update().get(pk=target)
        if job.state in service.ACTIVE:
            return build_response(409, "請等字幕工作完成後修改人物詞庫")
        if not isinstance(request.data, dict):
            return build_response(400, "請提供人物資料")
        try:
            result = save_entities(
                video,
                configuration()["data"],
                request.data.get("characters"),
                request.data.get("revision"),
                request.data.get("excluded"),
            )
        except (ValueError, TypeError) as exc:
            return build_response(400, str(exc))
        except OSError:
            return build_response(503, "人物詞庫寫入失敗，請保留修改並稍後重試")
        return build_response(200, "人物詞庫已儲存", result)

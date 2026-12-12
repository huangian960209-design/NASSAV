"""X 影片庫 API。"""

from __future__ import annotations

import asyncio
import mimetypes
import re
from pathlib import Path

from django.db import transaction
from django.http import FileResponse, StreamingHttpResponse
from django.utils.http import http_date

from nassav.api_utils import build_response
from nassav.models import XCreator, XTag, XVideo
from nassav.playback_progress import (
    StaleProgressError,
    apply_playback_progress_update,
    parse_client_updated_at,
)
from nassav.views import SchemaAPIView

from .images import XImageUploadError, save_jpeg
from .paths import avatar_root, cover_root, meta_root, xvideo_root
from .scan import scan_xvideo_library
from .serialize import (
    avatar_file,
    cover_file,
    creator_dict,
    list_creators,
    list_tags,
    list_videos,
    tag_dict,
    video_dict,
    video_file,
)


def _truthy(value) -> bool:
    return value in (True, 1, "1", "true", "True", "yes")


def _replace_named(model, names):
    cleaned: list[str] = []
    seen: set[str] = set()
    limit = model._meta.get_field("name").max_length
    for raw in names or []:
        name = str(raw or "").strip()
        if not name:
            continue
        key = name.casefold()
        if key in seen:
            continue
        seen.add(key)
        cleaned.append(name[:limit])
    objects = []
    for name in cleaned:
        obj, _created = model.objects.get_or_create(name=name)
        objects.append(obj)
    return objects


def _file_response(path: Path):
    content_type = mimetypes.guess_type(path.name)[0] or "application/octet-stream"
    response = FileResponse(path.open("rb"), content_type=content_type)
    stat = path.stat()
    response["Last-Modified"] = http_date(stat.st_mtime)
    response["Cache-Control"] = "private, no-store"
    return response


class XVideoScanView(SchemaAPIView):
    """POST /api/xvideos/scan"""

    def post(self, request):
        summary = scan_xvideo_library()
        summary["directory"] = str(xvideo_root())
        summary["meta_directory"] = str(meta_root())
        return build_response(200, "success", summary)


class XVideoListView(SchemaAPIView):
    """GET /api/xvideos"""

    def get(self, request):
        data, pagination = list_videos(request.query_params)
        pagination["directory"] = str(xvideo_root())
        pagination["meta_directory"] = str(meta_root())
        return build_response(200, "success", data, pagination=pagination)


class XCreatorListView(SchemaAPIView):
    """GET /api/xvideos/creators"""

    def get(self, request):
        data, pagination = list_creators(request.query_params)
        return build_response(200, "success", data, pagination=pagination)


class XTagListView(SchemaAPIView):
    """GET /api/xvideos/tags"""

    def get(self, request):
        data, pagination = list_tags(request.query_params)
        return build_response(200, "success", data, pagination=pagination)


class XCreatorDetailView(SchemaAPIView):
    """GET /api/xvideos/creators/{id}"""

    def get(self, request, creator_id: int):
        creator = XCreator.objects.filter(pk=creator_id).first()
        if creator is None:
            return build_response(404, "創作者不存在", None)
        return build_response(200, "success", creator_dict(creator))


class XTagDetailView(SchemaAPIView):
    """GET /api/xvideos/tags/{id}"""

    def get(self, request, tag_id: int):
        tag = XTag.objects.filter(pk=tag_id).first()
        if tag is None:
            return build_response(404, "標籤不存在", None)
        return build_response(200, "success", tag_dict(tag))


class XCreatorAvatarView(SchemaAPIView):
    """GET/POST/DELETE /api/xvideos/creators/{id}/avatar"""

    def get(self, request, creator_id: int):
        creator = XCreator.objects.filter(pk=creator_id).first()
        if creator is None:
            return build_response(404, "創作者不存在", None)
        try:
            path = avatar_file(creator)
        except ValueError:
            return build_response(404, "頭像不存在", None)
        if path is None or not path.is_file():
            return build_response(404, "頭像不存在", None)
        return _file_response(path)

    def post(self, request, creator_id: int):
        creator = XCreator.objects.filter(pk=creator_id).first()
        if creator is None:
            return build_response(404, "創作者不存在", None)
        destination = avatar_root() / f"{creator.id}.jpg"
        try:
            save_jpeg(request.FILES.get("file"), destination)
        except XImageUploadError as exc:
            return build_response(400, str(exc), None)
        creator.avatar_filename = destination.name
        creator.save(update_fields=["avatar_filename", "updated_at"])
        return build_response(200, "success", creator_dict(creator))

    def delete(self, request, creator_id: int):
        creator = XCreator.objects.filter(pk=creator_id).first()
        if creator is None:
            return build_response(404, "創作者不存在", None)
        if creator.avatar_filename:
            path = avatar_root() / creator.avatar_filename
            if path.is_file():
                path.unlink()
        creator.avatar_filename = ""
        creator.save(update_fields=["avatar_filename", "updated_at"])
        return build_response(200, "success", creator_dict(creator))


class XVideoDetailView(SchemaAPIView):
    """GET/PATCH/DELETE /api/xvideos/{id}"""

    def get(self, request, video_id: int):
        video = (
            XVideo.objects.prefetch_related("creators", "tags")
            .filter(pk=video_id)
            .first()
        )
        if video is None:
            return build_response(404, "影片不存在", None)
        return build_response(200, "success", video_dict(video, detail=True))

    def patch(self, request, video_id: int):
        video = (
            XVideo.objects.prefetch_related("creators", "tags")
            .filter(pk=video_id)
            .first()
        )
        if video is None:
            return build_response(404, "影片不存在", None)
        data = request.data if isinstance(request.data, dict) else {}
        if not data:
            return build_response(400, "未提供任何要更新的欄位", None)

        if "title" in data:
            title = str(data.get("title") or "").strip()
            if len(title) > 8000:
                return build_response(400, "內文不可超過 8000 字", None)
            video.title = title
            video.title_customized = True
        if "creators" in data:
            names = data.get("creators")
            if not isinstance(names, list):
                return build_response(400, "創作者必須是名稱陣列", None)
            video.creators.set(_replace_named(XCreator, names))
            video.creators_customized = True
        if "tags" in data:
            names = data.get("tags")
            if not isinstance(names, list):
                return build_response(400, "標籤必須是名稱陣列", None)
            video.tags.set(_replace_named(XTag, names))
        if "is_favorite" in data:
            video.is_favorite = _truthy(data.get("is_favorite"))
        if "watched" in data:
            video.watched = _truthy(data.get("watched"))
        if "rating" in data:
            try:
                rating = int(data["rating"])
            except (TypeError, ValueError):
                return build_response(400, "評分必須是 0 到 4 的整數", None)
            if rating < 0 or rating > 4:
                return build_response(400, "評分必須是 0 到 4 的整數", None)
            video.rating = rating
        if "user_note" in data:
            note = str(data.get("user_note") or "")
            if len(note) > 20000:
                return build_response(400, "備註過長", None)
            video.user_note = note

        video.save()
        video = XVideo.objects.prefetch_related("creators", "tags").get(pk=video.pk)
        return build_response(200, "success", video_dict(video, detail=True))

    def delete(self, request, video_id: int):
        from nassav.video_file_deletion import unlink_video_file

        from .paths import resolve_under

        video = XVideo.objects.filter(pk=video_id).first()
        if video is None:
            return build_response(404, "影片不存在", None)
        try:
            target = resolve_under(xvideo_root(), video.relative_path)
            cover = (
                resolve_under(cover_root(), video.cover_filename)
                if video.cover_source in {"upload", "frame"} and video.cover_filename
                else None
            )
        except ValueError:
            return build_response(400, "影片或封面路徑無效，未刪除", None)
        try:
            unlink_video_file(target)
            if cover is not None:
                cover.unlink(missing_ok=True)
        except OSError:
            return build_response(
                409, "無法刪除檔案，請停止播放後重試；紀錄已保留", None
            )
        video.delete()
        return build_response(200, "success", {"id": video_id})


class XVideoCoverView(SchemaAPIView):
    """GET/POST/DELETE /api/xvideos/{id}/cover"""

    def get(self, request, video_id: int):
        video = XVideo.objects.filter(pk=video_id).first()
        if video is None:
            return build_response(404, "影片不存在", None)
        try:
            path = cover_file(video)
        except ValueError:
            return build_response(404, "封面不存在", None)
        if path is None or not path.is_file():
            return build_response(404, "封面不存在", None)
        return _file_response(path)

    def post(self, request, video_id: int):
        video = XVideo.objects.filter(pk=video_id).first()
        if video is None:
            return build_response(404, "影片不存在", None)
        destination = cover_root() / f"{video.id}.jpg"
        try:
            save_jpeg(request.FILES.get("file"), destination)
        except XImageUploadError as exc:
            return build_response(400, str(exc), None)
        video.cover_filename = destination.name
        video.cover_source = "upload"
        video.cover_customized = True
        video.save(
            update_fields=[
                "cover_filename",
                "cover_source",
                "cover_customized",
                "updated_at",
            ]
        )
        return build_response(200, "success", video_dict(video, detail=True))

    def delete(self, request, video_id: int):
        video = XVideo.objects.filter(pk=video_id).first()
        if video is None:
            return build_response(404, "影片不存在", None)
        if video.cover_source in {"upload", "frame"} and video.cover_filename:
            path = cover_root() / video.cover_filename
            if path.is_file():
                path.unlink()
        video.cover_filename = ""
        video.cover_source = ""
        video.cover_customized = True
        video.save(
            update_fields=[
                "cover_filename",
                "cover_source",
                "cover_customized",
                "updated_at",
            ]
        )
        return build_response(200, "success", video_dict(video, detail=True))


class XVideoStreamView(SchemaAPIView):
    """GET /api/xvideos/{id}/stream"""

    chunk_size = 256 * 1024

    async def _iter_file(self, path: Path, start: int, length: int):
        from nassav.video_stream_registry import (
            open_registered_video_file,
            unregister_video_file,
        )

        try:
            handle = await asyncio.to_thread(open_registered_video_file, path)
        except FileNotFoundError:
            return
        try:
            await asyncio.to_thread(handle.seek, start)
            remaining = length
            while remaining > 0:
                chunk = await asyncio.to_thread(
                    handle.read, min(self.chunk_size, remaining)
                )
                if not chunk:
                    break
                remaining -= len(chunk)
                yield chunk
        except (ValueError, OSError):
            if not handle.closed:
                raise
        finally:
            unregister_video_file(path, handle)
            await asyncio.to_thread(handle.close)

    def get(self, request, video_id: int):
        video = XVideo.objects.filter(pk=video_id).first()
        if video is None or not video.file_exists:
            return build_response(404, "影片不存在", None)
        try:
            path = video_file(video)
        except ValueError:
            return build_response(404, "影片不存在", None)
        if not path.is_file():
            return build_response(404, "影片不存在", None)

        return self.stream_file(request, path)

    def stream_file(self, request, path: Path):
        """Serve a validated local video with browser-compatible byte ranges."""
        file_size = path.stat().st_size
        content_type = mimetypes.guess_type(path.name)[0] or "video/mp4"
        range_header = request.headers.get("Range")
        start = 0
        end = file_size - 1
        status_code = 200
        if range_header:
            match = re.fullmatch(r"bytes=(\d*)-(\d*)", range_header.strip())
            if not match or (not match.group(1) and not match.group(2)):
                response = StreamingHttpResponse(status=416)
                response["Content-Range"] = f"bytes */{file_size}"
                return response
            if match.group(1):
                start = int(match.group(1))
                end = int(match.group(2)) if match.group(2) else end
            else:
                suffix_length = int(match.group(2))
                if suffix_length <= 0:
                    response = StreamingHttpResponse(status=416)
                    response["Content-Range"] = f"bytes */{file_size}"
                    return response
                start = max(file_size - suffix_length, 0)
            if start >= file_size or start > end:
                response = StreamingHttpResponse(status=416)
                response["Content-Range"] = f"bytes */{file_size}"
                return response
            end = min(end, file_size - 1)
            status_code = 206

        length = max(end - start + 1, 0)
        filename = path.name.replace('"', "").replace("\n", "").replace("\r", "")
        response = StreamingHttpResponse(
            self._iter_file(path, start, length),
            status=status_code,
            content_type=content_type,
        )
        response["Accept-Ranges"] = "bytes"
        response["Content-Length"] = str(length)
        response["Content-Disposition"] = f'inline; filename="{filename}"'
        response["Cache-Control"] = "private, no-store"
        if status_code == 206:
            response["Content-Range"] = f"bytes {start}-{end}/{file_size}"
        return response


class XVideoProgressView(SchemaAPIView):
    """POST /api/xvideos/{id}/progress"""

    def post(self, request, video_id: int):
        data = request.data if isinstance(request.data, dict) else {}
        client_updated_at = parse_client_updated_at(data.get("client_updated_at"))
        playback_kwargs = {}
        if "playback_position_seconds" in data:
            playback_kwargs["position_seconds"] = data.get("playback_position_seconds")
        if _truthy(data.get("reset_playback_position")):
            playback_kwargs["reset_playback_position"] = True
        if _truthy(data.get("increment_watch_count")):
            playback_kwargs["increment_watch_count"] = True
        if not playback_kwargs:
            return build_response(400, "未提供播放進度", None)
        if client_updated_at is not None:
            playback_kwargs["client_updated_at"] = client_updated_at

        stale = False
        with transaction.atomic():
            video = XVideo.objects.select_for_update().filter(pk=video_id).first()
            if video is None:
                return build_response(404, "影片不存在", None)
            try:
                updated = apply_playback_progress_update(video, **playback_kwargs)
            except StaleProgressError:
                stale = True
                playback_kwargs.pop("position_seconds", None)
                playback_kwargs.pop("client_updated_at", None)
                updated = []
                if playback_kwargs:
                    updated = apply_playback_progress_update(video, **playback_kwargs)
            except ValueError as exc:
                return build_response(400, str(exc), None)
            if updated:
                video.save(update_fields=[*updated, "updated_at"])

        video.refresh_from_db()
        payload = video_dict(video, detail=True)
        payload["stale"] = stale
        return build_response(200, "success", payload)

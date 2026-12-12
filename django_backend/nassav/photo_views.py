"""Authenticated photo API; files never use client-supplied filesystem paths."""

from django.db.models import Q, F, CharField, Value
from django.db.models.functions import Cast, Concat, MD5
from django.utils import timezone
from django.http import FileResponse, Http404
from django.shortcuts import get_object_or_404

from .api_utils import build_response
from .photo_library import (
    normalize_tags,
    photo_data,
    storage,
    upload_photo,
    scan_photos,
    delete_source_files,
)
from .photo_models import Photo
from .views import SchemaAPIView


class PhotosView(SchemaAPIView):
    def get(self, request):
        try:
            page = max(1, int(request.query_params.get("page", 1)))
            page_size = min(100, max(1, int(request.query_params.get("page_size", 48))))
        except (ValueError, TypeError):
            return build_response(400, "分頁參數無效")
        rows = Photo.objects.all()
        search = request.query_params.get("search", "").strip()[:255]
        if search:
            rows = rows.filter(
                Q(title__icontains=search) | Q(filename__icontains=search)
            )
        if request.query_params.get("favorite") == "true":
            rows = rows.filter(is_favorite=True)
        if request.query_params.get("recent") == "true":
            rows = rows.filter(viewed_at__isnull=False).order_by("-viewed_at", "-id")
        # JSON containment is unavailable on SQLite; exact tag matching stays portable.
        tag = request.query_params.get("tag", "").strip()
        all_tags = sorted(
            {
                tag
                for tags in Photo.objects.values_list("tags", flat=True)
                for tag in tags
            }
        )
        all_albums = sorted(
            {
                album
                for albums in Photo.objects.values_list("albums", flat=True)
                for album in albums
            }
        )
        if tag:
            rows = rows.filter(
                pk__in=[
                    pk for pk, tags in rows.values_list("pk", "tags") if tag in tags
                ]
            )
        album = request.query_params.get("album", "").strip()
        if album:
            rows = rows.filter(
                pk__in=[
                    pk
                    for pk, albums in rows.values_list("pk", "albums")
                    if album in albums
                ]
            )
        order = request.query_params.get("sort", "newest")
        if order == "oldest":
            rows = rows.order_by("created_at", "id")
        elif order == "random":
            seed = request.query_params.get("seed", "photos")[:64]
            rows = rows.annotate(
                shuffle=MD5(Concat(Cast("id", output_field=CharField()), Value(seed)))
            ).order_by("shuffle", "id")
        elif order == "title":
            rows = rows.order_by("title", "id")
        count = rows.count()
        offset = (page - 1) * page_size
        return build_response(
            200,
            "success",
            {
                "items": [photo_data(row) for row in rows[offset : offset + page_size]],
                "tags": all_tags,
                "albums": all_albums,
            },
            {"page": page, "page_size": page_size, "total": count},
        )

    def post(self, request):
        try:
            photo = upload_photo(request.FILES.get("file"))
        except ValueError as exc:
            return build_response(400, str(exc))
        return build_response(201, "success", photo_data(photo))


class PhotoDetailView(SchemaAPIView):
    def patch(self, request, photo_id):
        photo = get_object_or_404(Photo, pk=photo_id)
        try:
            payload = request.data
            if not isinstance(payload, dict):
                raise ValueError("請提供照片資料")
            if "title" in payload:
                title = payload["title"]
                if not isinstance(title, str) or not 0 < len(title.strip()) <= 255:
                    raise ValueError("標題需為 1–255 字")
                photo.title = title.strip()
            if "tags" in payload:
                photo.tags = normalize_tags(payload["tags"])
            if "albums" in payload:
                photo.albums = normalize_tags(payload["albums"])
            if "is_favorite" in payload:
                if not isinstance(payload["is_favorite"], bool):
                    raise ValueError("收藏狀態必須為布林值")
                photo.is_favorite = payload["is_favorite"]
        except ValueError as exc:
            return build_response(400, str(exc))
        photo.save(update_fields=["title", "tags", "albums", "is_favorite"])
        return build_response(200, "success", photo_data(photo))

    def delete(self, request, photo_id):
        photo = get_object_or_404(Photo, pk=photo_id)
        # Keep the row retryable if the filesystem refuses a deletion.
        try:
            if request.query_params.get("delete_source") == "true":
                delete_source_files(photo)
            storage.delete(photo)
        except ValueError as exc:
            return build_response(409, str(exc))
        except OSError:
            return build_response(409, "照片檔案被占用或無法刪除，請稍後重試")
        photo.delete()
        return build_response(200, "success")


class PhotoImageView(SchemaAPIView):
    def get(self, request, photo_id, thumbnail=False):
        photo = get_object_or_404(Photo, pk=photo_id)
        if thumbnail:
            try:
                thumbnail = int(request.query_params.get("size", 640))
            except (ValueError, TypeError):
                return build_response(400, "縮圖尺寸無效")
            if thumbnail not in (320, 640, 1280):
                return build_response(400, "縮圖尺寸需為 320、640 或 1280")
        try:
            path = storage.path(photo, thumbnail)
            handle = path.open("rb")
        except FileNotFoundError as exc:
            raise Http404("找不到照片檔案") from exc
        response = FileResponse(
            handle,
            content_type="image/webp"
            if thumbnail and path.suffix.lower() == ".webp"
            else f"image/{'jpeg' if photo.format == 'JPEG' else photo.format.lower()}",
        )
        response["Cache-Control"] = "private, no-store"
        response["X-Content-Type-Options"] = "nosniff"
        return response


class PhotoViewedView(SchemaAPIView):
    def post(self, request, photo_id):
        photo = get_object_or_404(Photo, pk=photo_id)
        Photo.objects.filter(pk=photo.pk).update(
            viewed_at=timezone.now(), view_count=F("view_count") + 1
        )
        return build_response(200, "success")


class PhotoScanView(SchemaAPIView):
    def post(self, request):
        return build_response(200, "success", scan_photos())

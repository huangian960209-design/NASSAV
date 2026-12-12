"""
服务层：封装下载器和刮削器逻辑
"""

from pathlib import Path
from typing import Callable, Optional

from django.conf import settings
from django.core.paginator import Paginator
from loguru import logger

# 导入常量（为了向后兼容，重新导出HEADERS）
from nassav.constants import HEADERS
from nassav.m3u8downloader import M3u8DownloaderBase, N_m3u8DL_RE
from nassav.m3u8downloader.MissAVHLS import MissAVHLS
from nassav.source.SourceManager import SourceManager, source_manager
from nassav.utils import parse_duration


class VideoDownloadService:
    """视频下载服务"""

    def __init__(
        self,
        resource_manager: SourceManager,
        m3u8_downloader: M3u8DownloaderBase,
        missav_downloader: M3u8DownloaderBase | None = None,
    ):
        """
        初始化视频下载服务

        Args:
            resource_manager: 资源管理器（获取元数据、封面等）
            m3u8_downloader: M3U8 下载器（下载视频流）
        """
        self.manager = resource_manager
        self.m3u8_downloader = m3u8_downloader
        self.missav_downloader = missav_downloader or MissAVHLS(
            proxy=m3u8_downloader.proxy
        )

    def download_video(
        self, avid: str, progress_callback: Optional[Callable] = None
    ) -> bool:
        """
        下载视频
        优先从缓存的元数据读取 m3u8 URL，避免重复 fetch_html

        Args:
            avid: 视频编号
            progress_callback: 进度回调函数
        """
        from nassav.resource_service import resource_service

        avid = avid.upper()
        self.manager.get_resource_dir(avid)

        # 优先从缓存读取元数据
        info = resource_service.load_cached_metadata(avid)
        if info and info.m3u8:
            domain = self._get_domain_from_source(info.source)
        else:
            # 缓存不存在，重新获取
            logger.warning(f"缓存不存在，重新获取 {avid} 的信息")

            try:
                # 使用resource_service添加资源(如果不存在)
                result = resource_service.add_resource(avid, source="any")
                info = resource_service.load_cached_metadata(avid)

                if not info:
                    logger.error(f"无法获取 {avid} 的下载信息")
                    return False

                domain = self._get_domain_from_source(info.source)

            except Exception as e:
                # 资源已存在等异常也视为成功,尝试加载缓存
                logger.warning(f"添加资源异常: {e}, 尝试加载缓存")
                info = resource_service.load_cached_metadata(avid)

                if not info:
                    logger.error(f"无法获取 {avid} 的下载信息: {e}")
                    return False

                domain = self._get_domain_from_source(info.source)

        # 解析视频时长（用于日志显示）
        duration_seconds = parse_duration(info.duration) if info.duration else None

        # 下载m3u8视频（使用 Redis 分布式锁确保只有一个下载任务运行）
        try:
            result = self._download_m3u8(
                info.m3u8,
                avid,
                domain,
                duration_seconds,
                progress_callback,
                source_name=info.source,
            )
        except Exception as exc:
            status = getattr(getattr(exc, "response", None), "status_code", None)
            if info.source.lower() != "missav" or status != 403:
                raise
            logger.warning(
                "MissAV stream denied; refreshing the current player address once"
            )
            resource_service.refresh_resource(
                avid,
                scrape=False,
                download_cover=False,
            )
            info = resource_service.load_cached_metadata(avid)
            if not info or not info.m3u8:
                raise RuntimeError(
                    "MissAV stream refresh returned no playlist"
                ) from exc
            result = self._download_m3u8(
                info.m3u8,
                avid,
                domain,
                duration_seconds,
                progress_callback,
                source_name=info.source,
            )
        logger.info(f"[{avid}] 视频下载{'成功' if result else '失败'}")
        return result

    def _get_domain_from_source(self, source: str) -> str:
        """根据 downloader 名称获取对应的 domain"""
        source_lower = source.lower()
        source_config = settings.SOURCE_CONFIG.get(source_lower, {})
        return source_config.get("domain", source_lower + ".com")

    def _download_m3u8(
        self,
        url: str,
        avid: str,
        domain: str,
        total_duration: Optional[int] = None,
        progress_callback: Optional[Callable] = None,
        *,
        source_name: str = "",
    ) -> bool:
        """使用注入的 M3U8 下载器下载视频"""
        avid_upper = avid.upper()
        # 输出到新的 VIDEO_DIR，文件命名为 {AVID}.mp4
        resource_dir = Path(settings.VIDEO_DIR)

        duration_str = f"{total_duration // 60}分钟" if total_duration else "未知"
        logger.info(f"开始下载 {avid_upper} (预计时长: {duration_str})")
        downloader = (
            self.missav_downloader
            if source_name.lower() == "missav"
            else self.m3u8_downloader
        )
        logger.info(f"使用下载器: {downloader.get_downloader_name()}")

        # 调用注入的 M3U8 下载器
        success = downloader.download(
            url=url,
            output_dir=resource_dir,
            output_name=avid_upper,
            referer=f"https://{domain}/",
            user_agent=HEADERS["User-Agent"],
            thread_count=32,
            retry_count=5,
            progress_callback=progress_callback,
        )

        if success:
            # 确保输出文件为 MP4 格式
            downloader.ensure_mp4(resource_dir, avid_upper)

        return success


# 全局服务实例（使用依赖注入）
video_download_service = VideoDownloadService(
    resource_manager=source_manager,
    m3u8_downloader=N_m3u8DL_RE(proxy=settings.DOWNLOAD_PROXY_URL or None),
)


def resource_queryset(params):
    """Return (objects, pagination) for resources list based on params dict/querydict.

    Supported params: file_exists (true/false), source (comma separated), ordering,
    page, page_size.
    """
    from nassav.models import AVResource

    qs = AVResource.objects.all()

    # 优化查询：预加载关联对象，避免 N+1 查询问题
    qs = qs.prefetch_related("genres")

    # support status: downloaded/pending/all (alias to file_exists)
    status = params.get("status")
    if status:
        s = str(status).lower()
        if s == "downloaded":
            qs = qs.filter(file_exists=True)
        elif s == "pending":
            qs = qs.filter(file_exists=False)

    # legacy/file_exists parameter (boolean-like)
    fe = params.get("file_exists")
    if fe is not None:
        if str(fe).lower() in ("1", "true", "yes"):
            qs = qs.filter(file_exists=True)
        else:
            qs = qs.filter(file_exists=False)

    source = params.get("source")
    if source:
        sources = [s.strip() for s in str(source).split(",") if s.strip()]
        qs = qs.filter(source__in=sources)

    # filter by actor (accept actor id or name fragment)
    actor = params.get("actor")
    if actor:
        try:
            aid = int(actor)
            qs = qs.filter(actors__id=aid)
        except Exception:
            a = str(actor).strip()
            if a:
                qs = qs.filter(actors__name__icontains=a)
        qs = qs.distinct()

    # filter by genre (accept genre id or name fragment)
    genre = params.get("genre")
    if genre:
        try:
            gid = int(genre)
            qs = qs.filter(genres__id=gid)
        except Exception:
            g = str(genre).strip()
            if g:
                qs = qs.filter(genres__name__icontains=g)
        qs = qs.distinct()

    # filter by watched status
    watched = params.get("watched")
    if watched is not None:
        if str(watched).lower() in ("1", "true", "yes"):
            qs = qs.filter(watched=True)
        elif str(watched).lower() in ("0", "false", "no"):
            qs = qs.filter(watched=False)

    # filter by favorite status
    is_favorite = params.get("is_favorite")
    if is_favorite is not None:
        if str(is_favorite).lower() in ("1", "true", "yes"):
            qs = qs.filter(is_favorite=True)
        elif str(is_favorite).lower() in ("0", "false", "no"):
            qs = qs.filter(is_favorite=False)

    if params.get("publisher"):
        try:
            publisher_id = int(params["publisher"])
        except (ValueError, TypeError):
            return qs.none()
        qs = qs.filter(publishers__id=publisher_id).distinct()
    if params.get("series"):
        from nassav.series_groups import find_series_name_by_id

        try:
            series_name = find_series_name_by_id(int(params["series"]))
        except (ValueError, TypeError):
            series_name = None
        qs = qs.filter(metadata__series=series_name) if series_name else qs.none()
    if params.get("region"):
        qs = qs.filter(region=params["region"])
    if str(params.get("has_rating", "")).lower() in {"true", "1"}:
        qs = qs.filter(rating__gt=0)
    elif str(params.get("has_rating", "")).lower() in {"false", "0"}:
        qs = qs.filter(rating=0)

    # Search titles, notes and explicit actor/genre/publisher prefixes.
    search = params.get("search")
    if search:
        from nassav.advanced_search import (
            apply_parsed_advanced_search,
            parse_advanced_search,
        )

        qs = apply_parsed_advanced_search(qs, parse_advanced_search(search))

    ordering = params.get("ordering")
    if ordering:
        # 当按 video_saved_at 排序时，只返回已下载的视频
        # 避免返回 video_saved_at 为 NULL 的未下载资源
        if "video_saved_at" in ordering and not (
            params.get("anchor_avid")
            or str(params.get("downloaded_feed", "")).lower() in {"true", "1"}
        ):
            qs = qs.filter(file_exists=True, video_saved_at__isnull=False)
        qs = qs.order_by(ordering)

    return qs


def pick_random_resource(params):
    from nassav.random_pick import random_pick_resource

    return random_pick_resource(resource_queryset(params))


def list_resources(params):
    qs = resource_queryset(params)
    downloaded_feed = bool(params.get("anchor_avid")) or str(
        params.get("downloaded_feed", "")
    ).lower() in {"true", "1"}
    if downloaded_feed:
        from django.db.models import F

        qs = qs.filter(file_exists=True).order_by(
            F("video_saved_at").desc(nulls_last=True), "avid"
        )
    # pagination
    try:
        page = int(params.get("page", 1))
    except Exception:
        page = 1
    try:
        page_size = min(200, max(1, int(params.get("page_size", 20))))
    except Exception:
        page_size = 20

    anchor_offset = None
    if downloaded_feed and params.get("anchor_avid"):
        anchor = str(params["anchor_avid"]).strip().upper()
        anchor_offset = next(
            (
                index
                for index, avid in enumerate(qs.values_list("avid", flat=True))
                if avid == anchor
            ),
            None,
        )
        if "page" not in params and anchor_offset is not None:
            page = anchor_offset // page_size + 1
    paginator = Paginator(qs, page_size)
    page_obj = paginator.get_page(page)

    return page_obj.object_list, {
        "total": paginator.count,
        "page": page_obj.number,
        "page_size": page_size,
        "pages": paginator.num_pages,
        **(
            {
                "anchor_found": anchor_offset is not None,
                "anchor_offset": anchor_offset,
                "anchor_index": anchor_offset % page_size
                if anchor_offset is not None
                and anchor_offset // page_size + 1 == page_obj.number
                else None,
            }
            if downloaded_feed
            else {}
        ),
    }

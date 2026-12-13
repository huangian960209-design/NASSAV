from django.urls import path

from . import auth_views, views
from .subtitle_views import SubtitlesView, SubtitleTrackView
from .subtitle_model_views import SubtitleModelsView
from .analytics_views import (
    AnalyticsDataView,
    AnalyticsEventsView,
    AnalyticsHighlightsView,
    AnalyticsOverviewView,
    AnalyticsRecapView,
    AnalyticsSettingsView,
)
from .actor_maintenance_views import (
    ActorAvatarMaintenanceView,
    ActorProfileView,
    ActorLibraryFacetsView,
    ActorMatchView,
)
from .collection_views import (
    CollectionsView,
    CollectionDetailView,
    CollectionItemsView,
    CollectionItemsReorderView,
    ResourceCollectionMembershipView,
)
from .resource_groups import (
    PublishersListView,
    ResourceRegionsView,
    SeriesListView,
    ResourceRelatedView,
)
from .download_stream import DownloadLookaheadView, DownloadStreamView
from .xvideo import views as xvideo_views
from .photo_views import (
    PhotosView,
    PhotoDetailView,
    PhotoImageView,
    PhotoScanView,
    PhotoViewedView,
)

app_name = "nassav"

urlpatterns = [
    path("api/subtitle-models", SubtitleModelsView.as_view(), name="subtitle-models"),
    path("api/subtitles/<str:target>", SubtitlesView.as_view(), name="subtitles"),
    path(
        "api/subtitles/<str:target>/<str:language>.vtt",
        SubtitleTrackView.as_view(),
        name="subtitle-track",
    ),
    path("api/photos", PhotosView.as_view(), name="photos"),
    path("api/photos/scan", PhotoScanView.as_view(), name="photo-scan"),
    path(
        "api/photos/<uuid:photo_id>/viewed",
        PhotoViewedView.as_view(),
        name="photo-viewed",
    ),
    path("api/photos/<uuid:photo_id>", PhotoDetailView.as_view(), name="photo-detail"),
    path(
        "api/photos/<uuid:photo_id>/image", PhotoImageView.as_view(), name="photo-image"
    ),
    path(
        "api/photos/<uuid:photo_id>/thumbnail",
        PhotoImageView.as_view(),
        {"thumbnail": True},
        name="photo-thumbnail",
    ),
    path(
        "api/insights/settings",
        AnalyticsSettingsView.as_view(),
        name="insights-settings",
    ),
    path("api/insights/events", AnalyticsEventsView.as_view(), name="insights-events"),
    path(
        "api/insights/overview",
        AnalyticsOverviewView.as_view(),
        name="insights-overview",
    ),
    path(
        "api/insights/recap/<int:year>",
        AnalyticsRecapView.as_view(),
        name="insights-recap",
    ),
    path("api/insights/data", AnalyticsDataView.as_view(), name="insights-data"),
    path(
        "api/insights/highlights",
        AnalyticsHighlightsView.as_view(),
        name="insights-highlights",
    ),
    path("api/actors/facets", ActorLibraryFacetsView.as_view(), name="actor-facets"),
    path("api/actors/match", ActorMatchView.as_view(), name="actor-match"),
    path(
        "api/actors/<int:actor_id>/profile",
        ActorProfileView.as_view(),
        name="actor-profile",
    ),
    path("api/collections", CollectionsView.as_view(), name="collections"),
    path(
        "api/collections/<int:collection_id>",
        CollectionDetailView.as_view(),
        name="collection-detail",
    ),
    path(
        "api/collections/<int:collection_id>/items",
        CollectionItemsView.as_view(),
        name="collection-items",
    ),
    path(
        "api/collections/<int:collection_id>/items/reorder",
        CollectionItemsReorderView.as_view(),
        name="collection-reorder",
    ),
    path(
        "api/resource/collection-membership",
        ResourceCollectionMembershipView.as_view(),
        name="resource-collection-membership",
    ),
    path(
        "api/resource/<str:avid>/related",
        ResourceRelatedView.as_view(),
        name="resource-related",
    ),
    path("api/publishers", PublishersListView.as_view(), name="publishers-list"),
    path("api/series", SeriesListView.as_view(), name="series-list"),
    path(
        "api/resources/regions", ResourceRegionsView.as_view(), name="resource-regions"
    ),
    path(
        "api/downloads/<str:avid>/stream",
        DownloadStreamView.as_view(),
        name="downloads-stream",
    ),
    path(
        "api/downloads/<str:avid>/lookahead",
        DownloadLookaheadView.as_view(),
        name="downloads-lookahead",
    ),
    path("api/auth/session", auth_views.session_view, name="auth-session"),
    path("api/auth/setup", auth_views.setup_view, name="auth-setup"),
    path("api/auth/login", auth_views.login_view, name="auth-login"),
    path("api/auth/logout", auth_views.logout_view, name="auth-logout"),
    path("api/auth/profiles", auth_views.profiles_view, name="auth-profiles"),
    path(
        "api/auth/profiles/<int:user_id>",
        auth_views.profile_detail_view,
        name="auth-profile-detail",
    ),
    # GET /api/source/list - 获取可用的下载源列表
    path("api/source/list", views.SourceListView.as_view(), name="source-list"),
    # GET/POST/DELETE /api/source/cookie - 源Cookie管理
    path("api/source/cookie", views.SourceCookieView.as_view(), name="source-cookie"),
    # GET/PUT /api/setting - 用户设置管理
    path("api/setting", views.UserSettingView.as_view(), name="user-setting"),
    # GET /api/storage/stats - 儲存用量與影片檔案清單
    path("api/storage/stats", views.StorageStatsView.as_view(), name="storage-stats"),
    # GET/PUT /api/storage/paths - 影片與 X 影片目錄設定
    path("api/storage/paths", views.StoragePathsView.as_view(), name="storage-paths"),
    # GET /api/resources - 统一资源列表（过滤/分页）
    path("api/resources", views.ResourcesListView.as_view(), name="resources-list"),
    # backward compatibility for legacy trailing slash path
    path("api/resources/", views.ResourcesListView.as_view()),
    # GET /api/recommendations - 推荐结果
    path(
        "api/recommendations",
        views.RecommendationsView.as_view(),
        name="recommendations",
    ),
    # backward compatibility for legacy trailing slash path
    path("api/recommendations/", views.RecommendationsView.as_view()),
    # GET /api/recommendations/options - 推荐器与策略选项
    path(
        "api/recommendations/options",
        views.RecommendationOptionsView.as_view(),
        name="recommendations-options",
    ),
    # GET /api/recommendations/metrics - 推荐效果与状态概览
    path(
        "api/recommendations/metrics",
        views.RecommendationMetricsView.as_view(),
        name="recommendations-metrics",
    ),
    # POST /api/recommendations/feedback - 记录推荐反馈
    path(
        "api/recommendations/feedback",
        views.RecommendationFeedbackView.as_view(),
        name="recommendations-feedback",
    ),
    # POST/DELETE /api/recommendations/seed-block - 手动屏蔽或取消屏蔽 actor/genre
    path(
        "api/recommendations/seed-block",
        views.RecommendationSeedBlockView.as_view(),
        name="recommendations-seed-block",
    ),
    # GET/POST/DELETE /api/recommendations/avid-blocklist - 手动管理资源黑名单
    path(
        "api/recommendations/avid-blocklist",
        views.RecommendationAvidBlocklistView.as_view(),
        name="recommendations-avid-blocklist",
    ),
    # POST /api/recommendations/reset - 清空推荐状态
    path(
        "api/recommendations/reset",
        views.RecommendationResetView.as_view(),
        name="recommendations-reset",
    ),
    # GET /api/recommendations/cover - 推荐封面代理缓存
    path(
        "api/recommendations/cover",
        views.RecommendationCoverView.as_view(),
        name="recommendations-cover",
    ),
    # GET /api/recommendations/demo - demo 推荐结果
    path(
        "api/recommendations/demo",
        views.RecommendationsDemoView.as_view(),
        name="recommendations-demo",
    ),
    # GET /api/actors - 演员列表及作品数（分页）
    path("api/actors", views.ActorsListView.as_view(), name="actors-list"),
    # backward compatibility for legacy trailing slash path
    path("api/actors/", views.ActorsListView.as_view()),
    # GET /api/actors/<int:actor_id>/detail - 获取演员详情与外部搜索结果
    path(
        "api/actors/<int:actor_id>/detail",
        views.ActorDetailView.as_view(),
        name="actor-detail",
    ),
    # GET /api/actors/<int:actor_id>/avatar - 获取演员头像图片
    path(
        "api/actors/<int:actor_id>/avatar",
        ActorAvatarMaintenanceView.as_view(),
        name="actor-avatar",
    ),
    # GET /api/genres - 类别列表及作品数（分页）
    path("api/genres", views.GenresListView.as_view(), name="genres-list"),
    # backward compatibility for legacy trailing slash path
    path("api/genres/", views.GenresListView.as_view()),
    # GET /api/genres/<int:genre_id>/detail - 获取类别详情与外部搜索结果
    path(
        "api/genres/<int:genre_id>/detail",
        views.GenreDetailView.as_view(),
        name="genre-detail",
    ),
    # GET /api/resource/cover?avid= - 根据avid获取封面图片
    path(
        "api/resource/cover", views.ResourceCoverView.as_view(), name="resource-cover"
    ),
    # GET /api/resource/{avid}/preview - 详情首屏预览（metadata + thumbnail_url）
    path(
        "api/resource/<str:avid>/preview",
        views.ResourcePreviewView.as_view(),
        name="resource-preview",
    ),
    # POST /api/resources/batch - 批量资源操作（add/delete/refresh）
    path(
        "api/resources/batch",
        views.ResourcesBatchView.as_view(),
        name="resources-batch",
    ),
    # POST /api/downloads/batch_submit - 批量提交下载任务
    path(
        "api/downloads/batch_submit",
        views.DownloadsBatchSubmitView.as_view(),
        name="downloads-batch-submit",
    ),
    # GET /api/resource/metadata?avid= - 根据avid获取视频元数据
    path(
        "api/resource/metadata",
        views.ResourceMetadataView.as_view(),
        name="resource-metadata",
    ),
    # Async resource jobs leave the legacy synchronous endpoints unchanged.
    path("api/resource/jobs", views.ResourceJobView.as_view(), name="resource-jobs"),
    path(
        "api/resource/jobs/batch",
        views.ResourceJobBatchView.as_view(),
        name="resource-jobs-batch",
    ),
    path(
        "api/resource/jobs/<uuid:task_id>",
        views.ResourceJobStatusView.as_view(),
        name="resource-job-status",
    ),
    # POST /api/resource/new - 通过avid获取资源信息（可指定source）
    path("api/resource", views.ResourceView.as_view(), name="resource-new"),
    # POST /api/resource/refresh/{avid} - 刷新已有资源的元数据和m3u8链接
    path(
        "api/resource/refresh/<str:avid>",
        views.RefreshResourceView.as_view(),
        name="resource-refresh",
    ),
    # DELETE /api/resource/{avid} - 删除整个资源目录
    path(
        "api/resource/<str:avid>",
        views.DeleteResourceView.as_view(),
        name="resource-delete",
    ),
    # PATCH /api/resource/{avid}/status - 更新资源的观看状态和收藏状态
    path(
        "api/resource/<str:avid>/status",
        views.ResourceStatusView.as_view(),
        name="resource-status",
    ),
    # GET /api/downloads/abspath?avid= - 返回视频文件的绝对路径，前面拼接 config.FilePathPrefix
    path(
        "api/downloads/abspath",
        views.DownloadAbspathView.as_view(),
        name="downloads-abspath",
    ),
    # POST /api/downloads/{avid} - 通过avid下载视频
    path(
        "api/downloads/<str:avid>", views.DownloadView.as_view(), name="downloads-new"
    ),
    # DELETE /api/downloads/{avid} - 删除已下载的视频
    path(
        "api/downloads/<str:avid>",
        views.DownloadView.as_view(),
        name="downloads-delete",
    ),
    # POST /api/downloads/mock/{avid} - 模拟下载任务（仅 DEBUG 模式）
    path(
        "api/downloads/mock/<str:avid>",
        views.MockDownloadView.as_view(),
        name="downloads-mock",
    ),
    # GET /api/tasks/queue/status - 获取任务队列状态
    path(
        "api/tasks/queue/status",
        views.TaskQueueStatusView.as_view(),
        name="task-queue-status",
    ),
    path(
        "api/xvideos/scan", xvideo_views.XVideoScanView.as_view(), name="xvideos-scan"
    ),
    path("api/xvideos", xvideo_views.XVideoListView.as_view(), name="xvideos-list"),
    path(
        "api/xvideos/creators",
        xvideo_views.XCreatorListView.as_view(),
        name="xvideos-creators",
    ),
    path(
        "api/xvideos/creators/<int:creator_id>",
        xvideo_views.XCreatorDetailView.as_view(),
        name="xvideos-creator-detail",
    ),
    path(
        "api/xvideos/creators/<int:creator_id>/avatar",
        xvideo_views.XCreatorAvatarView.as_view(),
        name="xvideos-creator-avatar",
    ),
    path("api/xvideos/tags", xvideo_views.XTagListView.as_view(), name="xvideos-tags"),
    path(
        "api/xvideos/tags/<int:tag_id>",
        xvideo_views.XTagDetailView.as_view(),
        name="xvideos-tag-detail",
    ),
    path(
        "api/xvideos/<int:video_id>",
        xvideo_views.XVideoDetailView.as_view(),
        name="xvideos-detail",
    ),
    path(
        "api/xvideos/<int:video_id>/cover",
        xvideo_views.XVideoCoverView.as_view(),
        name="xvideos-cover",
    ),
    path(
        "api/xvideos/<int:video_id>/stream",
        xvideo_views.XVideoStreamView.as_view(),
        name="xvideos-stream",
    ),
    path(
        "api/xvideos/<int:video_id>/progress",
        xvideo_views.XVideoProgressView.as_view(),
        name="xvideos-progress",
    ),
]

from .subtitle_views import SubtitleEntitiesView

urlpatterns += [
    path(
        "api/subtitles/<str:target>/entities",
        SubtitleEntitiesView.as_view(),
        name="subtitle-entities",
    )
]

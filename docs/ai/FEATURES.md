# 功能与测试定位

表内后端路径以 `django_backend/nassav/` 为基准，测试以 `django_backend/tests/` 为基准。
前端页面和组件见 [UI_MAP.md](UI_MAP.md)。这里只列入口与代表测试，不是完整测试清单。

| 功能                               | 后端入口 / 业务模块                                                                                                              | 代表测试文件                                                                                               |
| ---------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| 本機 AI 字幕、匯入、切換與工作管理 | `subtitle_views.py`、`subtitle_models.py`、`subtitles/`、`subtitle_tasks.py`；命令 `subtitle_library`                            | `test_subtitles.py`；前端 `subtitles.test.js`；設計 `django_backend/doc/subtitles.md`                      |
| 观看洞察、片段热度与年度回顾       | `analytics_models.py`、`analytics_service.py`、`analytics_views.py`                                                              | `test_video_insights.py`；前端 `insights.test.js`                                                          |
| 登录、CSRF、访问控制               | `auth_views.py`、`access.py`、`ws_origin.py`                                                                                     | 从 `tests/README.md` 的访问隔离回归定位                                                                    |
| 资源查询、过滤、编辑、评分/笔记    | `views.py`、`advanced_search.py`、`resource_editing.py`、`resource_user_fields.py`                                               | `test_advanced_search.py`、`test_resource_rating_note.py`                                                  |
| 添加/刷新、异步任务恢复            | `scrape_jobs.py`、`resource_service.py`、`resource_persistence.py`、`tasks.py`                                                   | `test_state_governance.py`；前端 `scrapeJobs.test.js`                                                      |
| 外部搜索、来源抓取、Cloudflare     | `external_search.py`、`source/SourceManager.py`、`source/MissAV.py`、`source/Jable.py`、`page_fetching/service.py`               | `test_external_search_detail_api.py`、`test_page_fetching.py`、`test_source_page_fetching.py`              |
| 下载及文件状态                     | `tasks.py`、`services.py`、`download_persistence.py`、`m3u8downloader/`、`missav_hls.py`                                         | `test_download_persistence.py`、`test_missav_hls.py`                                                       |
| 播放进度、串流、预读               | `playback_progress.py`、`download_stream.py`、`video_lookahead.py`、`video_stream_registry.py`                                   | `test_playback_progress_sync.py`、`test_download_stream.py`、`test_video_lookahead.py`                     |
| 演员资料、头像、名称与分类身份     | `actor_profile.py`、`actor_avatar.py`、`actor_identity.py`、`genre_identity.py`                                                  | `test_actor_profile.py`、`test_actor_avatar_upload.py`、`test_identity_links.py`、`test_genre_identity.py` |
| 厂商、系列、地区与相关作品         | `resource_groups.py`、`resource_production.py`、`series_groups.py`、`recommendation/related_recommendations.py`                  | `test_publishers.py`、`test_series_groups.py`、`test_related_recommendations.py`                           |
| 收藏清单与片段                     | `collection_views.py`、`resource_collections.py`、`models.py`                                                                    | `test_resource_collections.py`                                                                             |
| 随机挑选、推荐与反馈               | `random_pick.py`、`recommendation/manager.py`、`strategies.py`、`feedback.py`、`seed_profiles.py`                                | `test_random_pick.py`、`test_recommendations_demo.py`                                                      |
| X 影片库、侧车 HTML 与扫描         | `xvideo/views.py`、`scan.py`、`sidecar.py`、`watch.py`                                                                           | `test_xvideo_library.py`                                                                                   |
| 储存位置、容量、删除与媒体探测     | `storage_paths.py`、`storage_locations.py`、`storage_stats.py`、`video_file_deletion.py`、`media_probe.py`、`video_faststart.py` | `test_storage_paths.py`、`test_storage_stats.py`、`test_video_file_deletion.py`                            |
| MCP 只读影片库连接                 | `mcp_service.py`、`../django_project/mcp_server.py`                                                                              | `test_mcp_library.py`                                                                                      |

## 非后端功能

- 字幕翻譯品質：`django_backend/nassav/subtitles/translation.py`、`django_backend/scripts/setup-hymt3.ps1`；
  `django_backend/tests/test_subtitle_translation.py`；介面沿用 `SubtitlePanel.vue`。
- 翻譯階段保存／恢復：同上 translation.py、`tests/test_subtitle_translation_recovery.py`；
  `scripts/benchmark_subtitle_translation.py`、`experiment_subtitle_translation.py`、
  `verify_subtitle_translation_recovery.py`、`benchmark_subtitle_translation_pipeline.py`；
  隔離實驗的採用邊界及回退見 `django_backend/doc/subtitle-phase5-report.md`。

- 新版桌面洞察接入：`vue_frontend/insights-addon/`、`desktop/scripts/install-insights-addon.mjs`、`insights-bundle-adapter.mjs`；`vue_frontend/tests/insights-packaged.test.js`。保留现有打包 UI，见 `docs/desktop-insights.md`。

- 剧院、四格与短片流：`vue_frontend/src/components/theater/`，配套 `src/lib/reel-*.js`、`theater-*.js`；测试在 `vue_frontend/tests/` 的同主题文件。
- 本机收藏播放队列：`vue_frontend/src/stores/playbackQueue.js`、`src/lib/saved-playback-queues.js`；`tests/saved-playback-queues.test.js`。
- 专注训练：`vue_frontend/src/focus-training/`、`src/views/FocusTrainingView.vue`；`tests/focus-training.test.ts`（默认 JS 测试指令不包含此文件）。
- PWA：`vue_frontend/src/lib/pwa.js`、`src/components/PwaStatus.vue`、`pwa/`；`tests/pwa.test.js`。
- 桌面服务生命周期：`desktop/src/main/native-stack-manager.ts`、`process-supervisor.ts`、`service-manager.ts`；`desktop/tests/`。
- 扩充功能下载与打包：`scripts/package-media-harvest.ps1`，源码 `TwitterMediaHarvest/src/`；实现细节按 `docs/media-harvest-download.md` 定位。
- 進階字幕模型／品質預設：`subtitle_model_views.py`、`subtitles/advanced.py`、`subtitles/catalog.py`；
  `scripts/benchmark_subtitles.py`、`test_subtitle_advanced.py`；前端 `subtitle-presets.js`。
- Whisper 零長度片段與受限尾界相容：`django_backend/nassav/subtitles/recognition.py`；
  `django_backend/tests/test_subtitle_recognition.py`。必要字幕寫入重試位於 `subtitles/runner.py`。
- Whisper 時間戳局部重試／視窗快取：`subtitles/recognition_recovery.py`；
  `django_backend/tests/test_subtitle_recovery.py`、`test_subtitle_timing_subdivision.py`；
  整窗重試失敗後最多兩層 PCM 切片重辨識，仍嚴格驗證；工作錯誤分類在 `subtitles/engine.py`。
- 字幕效能 Phase 1/2 唯讀診斷：`django_backend/scripts/diagnose_subtitle_phases.py`；
  固定短中長樣本、隔離快取、GPU／token 回條及效能彙整，操作見 `scripts/README.md`。
  實測與限制見 `django_backend/doc/subtitle-phase12-report.md`。
- Whisper CUDA 選擇／GPU 資源鎖：`subtitles/asr_backend.py`、`subtitles/runner.py`；
  `scripts/setup_whisper_cuda.py` 驗證官方包後才安裝；`tests/test_subtitle_asr_backend.py`。
  模式與回退設定見 `django_backend/doc/subtitles.md`。
  驗收與回退紀錄見 `django_backend/doc/subtitle-cuda-report.md`。
- 字幕模型生命週期：`subtitles/model_runtime.py`、`Subtitles.ModelLifecycle`；
  `scripts/benchmark_subtitle_lifecycle.py`、`tests/test_subtitle_model_runtime.py`；
  所有權邊界與量測限制見 `django_backend/doc/subtitle-phase4a-report.md`。
- 智慧字幕分段／時間快取：`subtitles/alignment.py`、`subtitles/segmentation.py`、`subtitles/pipeline.py`；
  局部改寫的逐段時間證據匹配：`subtitles/timing_evidence.py`、`tests/test_subtitle_timing_evidence.py`。
  精度分類／離線音訊抽查：`scripts/audit_subtitle_timing.py`。
  `django_backend/tests/test_subtitle_segmentation.py`；原字幕面板提供分段參數及重新處理操作。
- 字幕後製／版本還原：`subtitles/postprocess.py`、`subtitles/management.py`；
  `SubtitlePanel.vue` 三分頁與 `subtitle-progress.js` 任務階段；同上分段測試涵蓋後製安全性。
- 字幕標點／換行：`subtitles/presentation.py`、`test_subtitle_presentation.py`；
  播放 cue 版面在 `vue_frontend/src/lib/subtitles.js`，共用樣式 `src/styles/subtitles.css`。
- 字幕增量 checkpoint／中斷恢復：`subtitles/checkpoints.py`、`subtitles/recognition_recovery.py`；
  `tests/test_subtitle_checkpoints.py`、`scripts/benchmark_subtitle_checkpoints.py`；
  驗收及回退見 `django_backend/doc/subtitle-phase4bc-report.md`。
- ASR 共用資產校驗與持續階段診斷：`subtitles/assets.py`、`subtitles/diagnostics.py`；
  `test_subtitle_assets.py`、`test_subtitle_performance.py`；進度標籤在 `src/lib/subtitle-progress.js`。
- 字幕人物詞庫／著色：`subtitles/entities.py`、`SubtitleEntitiesView`；
  `src/lib/subtitle-entities.js`、`test_subtitle_entities.py`、`subtitle-entities.test.js`。
  刪除及影片獨立候選排除共用詞庫 revision 與原子寫入；前端草稿／解除排除位於
  `src/components/subtitles/SubtitleCharacterDictionary.vue`、`src/lib/subtitle-dictionary.js`。

# 页面与 UI 定位

本仓库的**唯一正式前端**由 `vue_frontend/scripts/current-frontend.mjs` 驱动：**保留版侧边栏宿主**（`desktop/build/native-runtime/frontend/dist`）+ **增量模块**（`vue_frontend/home-feed/`、`vue_frontend/photo-library/`、`vue_frontend/insights-addon/`），由 `desktop/scripts/install-insights-addon.mjs` 与 `desktop/scripts/frontend-replacement-guard.mjs`（`assertCompleteFrontend`）保护。
**`vue_frontend/src/App.vue` 與 `src/router/index.js` 不是正式執行期入口**；嚴禁將 `dev`、`build`、`preview` 改回 `vite` / `src/App.vue` 或建立另一套前端。

- 首頁資訊流位於 `vue_frontend/home-feed/`，透過 `desktop/scripts/home-feed-adapter.mjs` 掛載於 `/`（詳見 [首頁資訊流](../home-feed.md)）。
- 照片庫位於 `vue_frontend/photo-library/`，透過 `desktop/scripts/photo-library-adapter.mjs` 掛載於 `/photos`、`/photos/favorites`、`/photos/albums`、`/photos/recent`（詳見 [照片庫](../photo-library.md)）。
- 觀看洞察、遠端存取設定（`insights-addon/`）、本機 AI 字幕管理中心（`SubtitlePanel.vue` / `insights-addon/subtitles.js`）與 X 影片詳情均透過 `install-insights-addon.mjs` 接入新版側邊欄宿主。
- 样式与色彩先查 `src/styles/main.css`、`tailwind.config.js`，遵循根规范的语义色彩、SVG 与组件复用要求。

## 路由已注册的页面

路由来源：`src/router/index.js`（共 31 條原生路由）。

| 路由                                                                                      | `src/views/` 文件                                                                                                  |
| ----------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| `/`                                                                                       | `HomeFeedView.vue`（整合 `home-feed/`）                                                                            |
| `/resources`                                                                              | `ResourcesView.vue`（含地區篩選、盲盒抽選、批次操作）                                                              |
| `/resources/actors`、`/actors/:actorId`                                                   | `ActorsView.vue`、`ActorDetailView.vue`                                                                            |
| `/resources/genres`、`/genres/:genreId`                                                   | `GenresView.vue`、`GenreDetailView.vue`                                                                            |
| `/resources/publishers`、`/publishers/:publisherId`                                       | `PublishersView.vue`、`PublisherDetailView.vue`                                                                    |
| `/resources/series`、`/series/:seriesId`                                                  | `SeriesView.vue`、`SeriesDetailView.vue`                                                                           |
| `/resources/collections`、`/collections/:collectionId`、`/collections/queues/:presetId`   | `CollectionsView.vue`、`CollectionDetailView.vue`、`SavedQueueDetailView.vue`                                      |
| `/resource/:avid`                                                                         | `ResourceDetailView.vue`（含站內播放、字幕中心、評分備註、收藏選單、相關作品）                                     |
| `/wall`                                                                                   | `PlaybackWallView.vue`                                                                                             |
| `/insights`                                                                               | `InsightsView.vue`；站內播放 `InsightsVideoPlayer.vue`，收集器 `src/lib/insights-collector.js`                     |
| `/photos`、`/photos/favorites`、`/photos/albums`、`/photos/recent`                        | `PhotoLibraryView.vue`（整合 `photo-library/`）                                                                    |
| `/x`、`/x/creators`、`/x/tags`、`/x/creators/:creatorId`、`/x/tags/:tagId`、`/x/:videoId` | `XVideosView.vue`、`XGroupsView.vue`、`XVideoDetailView.vue`                                                       |
| `/add`、`/downloads`、`/recommendations`、`/focus-training`、`/settings`                  | `AddResourceView.vue`、`DownloadsView.vue`、`RecommendationsView.vue`、`FocusTrainingView.vue`、`SettingsView.vue` |

`LoginView.vue` 由 `App.vue` 根據會話狀態展示；全局劇院（`SimpleTheaterMode`、`QuadTheaterMode`、`DownloadedReelTheater`）由 `App.vue` 掛載。

## 按交互定位

離開播放器時的錯誤提示：`src/lib/media-error.js`、
`desktop/scripts/player-error-adapter.mjs`；測試 `tests/media-error.test.js`。

字幕單項滑動選擇器：`src/components/SubtitleCarouselSelector.vue`，拖曳吸附規則
見 `src/lib/subtitle-carousel.js`，相關驗證 `tests/subtitle-carousel.test.js`。

字幕管理中心：`src/components/SubtitlePanel.vue`、`src/components/subtitles/` 與
`src/styles/subtitle-center.css`；由 `insights-addon/subtitles.js` 接入新版宿主。
功能對照與驗證邊界見 [字幕管理中心](../subtitle-center.md)，測試 `tests/subtitle-center.test.js`。
人物詞庫的單一編輯面板為 `src/components/subtitles/SubtitleCharacterDictionary.vue`；
搜尋、合併及已載入字幕位置匹配為 `src/lib/subtitle-dictionary.js`，測試 `tests/subtitle-dictionary.test.js`。

劇院關閉／預載清理：`src/lib/player-cleanup.js`、`src/lib/theater-stream-prepare.js`，
由 `insights-addon/host.js` 清理已移除的播放器；測試 `player-cleanup.test.js`。

播放器拖曳介接器 `desktop/scripts/progress-scrub-adapter.mjs` 已停用；
前端安裝器保留打包宿主原有的進度條與懸停預覽程式。

遠端存取六分頁：`src/components/settings/RemoteSettingsPanel.vue`，圖文引導 `RemoteGuideImage.vue`，
獨立 iframe 樣式為 `src/styles/remote-settings.css`，由 `insights-addon/remote-settings.js` 載入。
樣式排查、功能對照及驗收限制見 [remote-access-ui.md](../remote-access-ui.md)。

| 目标                         | 入口                                                                                                                                                                                              |
| ---------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 导航、全局通知、确认、选择   | `src/components/Navbar.vue`、`Toast.vue`、`ConfirmDialog.vue`、`CustomSelect.vue`                                                                                                                 |
| 资源卡、搜索、分页、批次操作 | `src/components/ResourceCard.vue`、`ResourceSearchBar.vue`、`ResourcePagination.vue`、`BatchControls.vue`                                                                                         |
| 演员、类别及其他分组卡       | `src/components/ActorGroupCard.vue`、`GenreGroupCard.vue`、`PublisherGroupCard.vue`、`SeriesGroupCard.vue`、`CollectionGroupCard.vue`                                                             |
| 演员维护、头像裁切、评分     | `src/components/ActorProfilePanel.vue`、`ActorAvatarCropDialog.vue`、`StarRatingInput.vue`                                                                                                        |
| 系统设置                     | `src/components/settings/SettingsModal.vue`、`SettingsSidebarMenu.vue` 及同目录各 Panel                                                                                                           |
| 进度、时间标记、预览         | `src/components/VideoTimestampMarkerBar.vue`、`ProgressScrubPreviewOverlay.vue`；`src/composables/usePlaybackProgress.js`、`useProgressScrubPreview.js`；`src/lib/timestamps.js`、`video-seek.js` |
| 剧院与短片流                 | `src/components/theater/SimpleTheaterMode.vue`、`QuadTheaterMode.vue`、`DownloadedReelTheater.vue`、`ReelStreamVideo.vue`                                                                         |
| 播放墙、筛选轮盘             | `src/views/PlaybackWallView.vue`、`src/components/PlaybackWallFilterWheel.vue`、`src/lib/playback-wall-layout.js`、`wheel-options.js`                                                             |
| 手机/平板、触控与卡片预览    | `src/composables/usePhoneLayout.js`、`useCardHoverPreview.js`；`src/lib/tablet-layout.js`、`touch-feedback.js`、`media-preview-player.js`                                                         |

请求集中在 `src/api/index.js`；页面状态优先查 `src/stores/` 对应模块，如 `resource.js`、
`settings.js`、`session.js`、`recommendations.js`、`websocket.js`。不要在页面平行复制 API 或状态同步逻辑。
桌面窗口与启动画面另查 `desktop/src/main/window-chrome.ts` 和 `desktop/src/renderer/`。

擴充功能下載頁樣式：`vue_frontend/src/styles/extension-download.css`；
新版宿主由 `insights-addon/settings-style.js` 與前端安裝器載入，修改時勿只改舊原始碼元件。
側欄短視窗捲動：`vue_frontend/src/styles/sidebar-overflow.css`（由宿主樣式入口載入）。
Liquid Glass 全站按鈕適配層（含全域開關）：`vue_frontend/src/lib/liquid-glass/`（含上游原版 WebGL2 引擎 `upstream/` 與凍結中性預設 `presets.ts`）與 `vue_frontend/insights-addon/liquid-glass-buttons.js`（掛載於 `host.js`、`main.js`、`remote-settings.js`、`remote.js`），樣式為 `src/styles/liquid-glass-toggle.css`。

新版 X 影片詳情：`vue_frontend/src/views/XVideoDetailView.vue` 與
`src/styles/x-video-detail.css`。`desktop/scripts/x-video-detail-adapter.mjs` 由安裝器編譯單一 SFC，
接回宿主 Vue、API、收藏選單與四星元件；沿用 `/x/:videoId`，不修改舊版路由。
以影片原始比例區分橫式、近正方形、直式，並依頁面可用寬度切換單／雙欄。

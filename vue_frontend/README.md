# NASSAV 前端（Vue 3 + Vite）

預設 `pnpm run dev`、`pnpm run build`、`pnpm run preview` 已統一透過 `scripts/current-frontend.mjs` 輸出新版側邊欄應用。舊 `src/App.vue` 不再作為預設應用入口；新版基底缺失時建置會停止，不回退到舊版。新版宿主與增量模組的整合流程詳見 [新版桌面前端的觀看洞察整合](../docs/desktop-insights.md)。

本前端基於 **Vue 3、Vite 5、Pinia、Vue Router 與 Tailwind CSS v4** 構建，預設透過同源 `/nassav/api/` 與 `/nassav/ws/` 與後端通訊。

- 全棧容器部署由根目錄 `compose.yaml` 提供 Nginx 閘道，詳見 [Compose 部署說明](../django_backend/doc/compose-deployment.md)。
- 安裝至 iOS / Android 主畫面與離線外殼說明見 [PWA 部署與驗證](../docs/pwa.md)。
- WebRTC P2P 遠端存取配對頁位於 `/insights-addon/remote.html`，部署與限制見 [遠端存取說明](../remote-access/README.md) 與 [遠端存取 UI](../docs/remote-access-ui.md)（預設維持原 HTTP 模式）。

## 功能與新版介面預覽

> 以下截圖取自最新側邊欄介面（影片封面與照片已做高斯模糊處理）。

- **首頁資訊流（`/`）**：提供「為我推薦」、「最近加入」、「我的精選」、「繼續觀看」分頁、X 影片貼文串流與右側「影音庫資訊／任務中心」，實作細節見 [首頁資訊流](../docs/home-feed.md)。

  ![首頁資訊流](public/preview/home.png)

- **資源庫與多維度瀏覽（`/resources`、`/resources/actors`、`/resources/genres`、`/resources/publishers`、`/resources/series`、`/resources/collections`）**：支援進階搜尋語法、地區與狀態篩選、盲盒抽選、輪盤、批次操作與自訂收藏清單。

  ![資源庫](public/preview/resource.png)

- **資源詳情與字幕管理中心（`/resource/:avid`）**：提供內建播放器、星級評價與時間戳備註、進度同步、劇院模式、多源刷新與本機 AI 字幕／人物詞庫著色，詳見 [字幕管理中心](../docs/subtitle-center.md)。

  ![資源詳情](public/preview/resourceDetail.png)

- **觀看洞察與年度回顧（`/insights`）**：統計有效播放時數、觀看趨勢、內容偏好、片段熱度、2026 Wrapped 年度回顧與成就，詳見 [觀看洞察設計](../django_backend/doc/video-insights.md)。

  ![觀看洞察](public/preview/insights.png)

- **照片庫（`/photos`）**：獨立四欄瀑布流照片索引，支援全部照片、收藏照片、相簿與最近檢視，詳見 [照片庫](../docs/photo-library.md)。

  ![照片庫](public/preview/photos.png)

- **系統設定與遠端存取（`/settings`）**：整合通用設定（主題／字型／頭像／顯示欄位）、時間訓練、書籤小工具、擴充功能套件下載、Cookie 管理、儲存資料與遠端存取設定精靈。

  ![系統設定](public/preview/settings.png)

- **其他核心頁面**：播放牆（`/wall`）、批次新增資源（`/add`）、下載管理（`/downloads`）、個人化推薦（`/recommendations`）與 X 影片詳情頁（`/x/:videoId`）。

## 技術棧

- Vue 3、Vite 5（`@vitejs/plugin-vue`）
- Pinia（狀態管理）、Vue Router（路由）、Axios（HTTP 請求）
- Tailwind CSS v4（設計系統語義變數）、`qrcode`（遠端配對 QR Code）

## 本機開發

> 需要 Node.js `>=18`（搭配遠端存取與桌面腳本建議 `>=22`）與 `pnpm 10`。

1. 安裝依賴

```bash
pnpm install
```

2. 啟動開發伺服器（預設監聽 `127.0.0.1:9780`）

```bash
pnpm run dev
```

- 開發代理：`/nassav/api/` 與 `/nassav/ws/` 預設轉發至 `http://127.0.0.1:9790`。後端不在該位址時，啟動前設定 `NASSAV_VITE_BACKEND_URL=http://後端主機:埠號`。
- 僅於可信區域網路跨裝置除錯時使用 `NASSAV_VITE_HOST=0.0.0.0 pnpm run dev`，並於後端 `ALLOWED_HOSTS` 與 `CSRF_TRUSTED_ORIGINS` 加入對應位址；切勿將開發伺服器直接暴露至公網。

3. 建置與預覽

```bash
pnpm run build          # 建置新版側邊欄應用（含洞察、首頁資訊流與照片庫模組）
pnpm run build:insights # 僅重建洞察／宿主增量模組
pnpm run preview
```

## 測試與檢查指令

```bash
pnpm run lint           # 全站 ESLint 檢查
pnpm run lint:fix       # 自動修復可修復的風格問題
pnpm run test           # 執行 Node 單元測試（tests/*.test.js）
pnpm run check          # 依序執行 lint + test + build
```

- `pnpm run test` 不包含 `tests/focus-training.test.ts`；完整跨子專案驗證指令見 [驗證與除錯指令](../docs/ai/COMMANDS.md)。
- 非同步刮削任務與 WebSocket 狀態恢復的測試位於 `tests/scrapeJobs.test.js`、`tests/session.test.js`、`tests/viteProxy.test.js`、`tests/websocket.test.js`。

## 部署說明

前端正式部署需要 HTML5 History 路由回退，以及 `/nassav/api/` 與 `/nassav/ws/` 的同源代理（含 WebSocket Upgrade 與 Service Worker 重新驗證標頭），詳見 [Compose 部署說明](../django_backend/doc/compose-deployment.md) 與 [PWA 部署與驗證](../docs/pwa.md)。

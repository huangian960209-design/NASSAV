# Nyxia 全系統品牌重塑唯讀盤點報告（階段一）

本報告為 Nyxia 品牌重塑遷移（Rebranding Migration）第一階段「唯讀盤點」的完整紀錄。盤點過程未修改任何既有程式碼、設定檔、資料庫或 Git 分支。

## 1. 盤點摘要與工作區狀態

### 1.1 Git 工作區狀態

目前 Git 工作區已有 **29 個未提交修改**，分布於以下子專案：

- `django_backend/`（核心模組與測試）
- `vue_frontend/`（元件、工具函式與測試）
- `desktop/`（`scripts/progress-scrub-adapter.mjs`）
- `remote-access/`（`desktop/publish.mjs`、`desktop/service.mjs`、`tests/desktop-publish.test.mjs`）
- `TwitterMediaHarvest/`（`GeneralOptions.test.tsx.snap`）

> [!WARNING]
> 進入第二階段（建立遷移分支與安全基準）前，必須先由使用者決定如何處理上述 29 個未提交變更，嚴禁覆蓋或遺失既有工作。

### 1.2 既有 `Nyxia` 命名現況

倉庫中已有部分遠端存取與桌面整合模組提前採用 `Nyxia` 命名：

- **環境變數相容層**：`remote-access/agent/server.mjs`（L354–363）與 `remote-access/desktop/settings.mjs`（L89–95）已實作 `NYXIA_*` 優先、`NASSAV_*` fallback 的讀取邏輯。
- **遠端信令與服務識別**：`remote-access/cloud/worker.js`（L31）、`remote-access/desktop/service.mjs`（L344）與 `remote-access/desktop/settings.mjs`（L8–9）已使用 `nyxia-remote-signal` 與 `nyxia-library`。
- **UI 與桌面整合**：`vue_frontend/src/components/settings/RemoteSettingsPanel.vue`、`vue_frontend/src/transport/remote-guide.js`、`vue_frontend/src/transport/remote-settings-api.js`、`desktop/src/main/remote-integration.ts` 及 `desktop/src/main/remote-host-preload.ts`（`window.nyxiaRemoteHost`、`nyxia-remote-host` partition）已使用 `Nyxia`。

### 1.3 專案架構與技術棧

| 子專案 / 位置 | 技術棧與版本 | 說明 |
| --- | --- | --- |
| `django_backend/` | Django 5.1+ / DRF / Celery 5.4+ / Redis / Channels / Uvicorn / drf-spectacular / MCP (`1.3.5`) | 後端 API、非同步抓取/下載/字幕任務，Django App 名稱為 `nassav` |
| `vue_frontend/` | Vue 3.4 / Vite 5 / Pinia / Tailwind CSS 4 / PWA (`1.3.5`) | 主前端介面，另含 `home-feed/`、`photo-library/`、`insights-addon/`、`focus-training/` |
| `desktop/` | Electron 38 / TypeScript 5.9 / electron-builder NSIS (`0.2.0`) | Windows 免 Docker 桌面版，內嵌 Python、Redis、Byparr、FFmpeg、N_m3u8DL-RE |
| `remote-access/` | Node.js 22+ / `ws` / Cloudflare Worker & Pages | WebRTC P2P 遠端存取代理與信令服務 |
| `TwitterMediaHarvest/` | React 19 / Webpack / MPL-2.0 (`4.5.9`) | Chrome/Edge 擴充功能原始碼，編譯產物輸出至 `nassav-media-harvest-chrome/` 與 `vue_frontend/public/extensions/nassav-media-harvest-chrome.zip` |
| 根目錄編排與腳本 | Docker Compose / GitHub Actions / PowerShell / Batch | `compose.yaml`、`compose.postgres.yaml`、`compose.gpu.yaml`、`.env.example`、`.github/workflows/ci.yml`、`scripts/` |

### 1.4 舊品牌變體與現有品牌資產

- **舊品牌字串變體**：`NASSAV`、`nassav`、`Nassav`、`NASSAV - 视频资源管理`、`NASSAV 影片库`、`NASSAV : X 下載器`、`nassav-frontend`、`nassav-desktop`、`nassav-remote-access`、`nassav-remote-signal`、`NASSAV_*`（共 51 個不重複環境變數）。
- **現有品牌圖示資產**：
  - 前端：`vue_frontend/public/brand-mark.png`、`vue_frontend/public/favicon.ico`、`vue_frontend/public/favicon.svg`、`vue_frontend/public/manifest.webmanifest`
  - 桌面端：`desktop/build/brand-mark.png`、`desktop/build/icon.ico`、`desktop/build/icon.png`、`desktop/src/renderer/brand-mark.png`
  - 註：目前尚未提供新版 Nyxia Logo / Favicon，第三階段將先建立中央 Brand Config 與資產對應，保留既有圖示並標記待替換。

---

## 2. 低風險項目（使用者可見文字、品牌設定與文件）

此類變更僅影響對外顯示文字、靜態品牌設定與說明文件，不牽涉資料儲存鍵值、API 路徑或系統識別。

### 2.1 中央品牌設定（待新增）

- 建議於 `vue_frontend/src/config/brand.js`（或對應模組）建立 `BRAND` 常數，集中管理品牌名稱、標語、資源路徑與模組顯示名稱，供各 Vue 元件引用。

### 2.2 前端 HTML 與 PWA 顯示名稱

| 檔案 | 修改位置與內容 | 備註 / 保留項 |
| --- | --- | --- |
| `vue_frontend/index.html` | L12 `apple-mobile-web-app-title`、L28 `<title>` | 保留 L23 `localStorage.getItem('nassav-tablet-layout')` |
| `vue_frontend/public/manifest.webmanifest` | L3 `name`、L4 `short_name`、L5 `description` | **保留 `"id": "/"`、`"start_url": "/"`、`"scope": "/"`** |
| `vue_frontend/insights-addon/remote.html` | L7 `<title>` | 改為 `Nyxia 遠端存取` |

### 2.3 前端 UI 元件與頁面文案

| 檔案 | 行號 | 修改內容 |
| --- | --- | --- |
| `vue_frontend/src/App.vue` | L95–96 | 啟動/載入畫面 `alt` 與品牌名稱 |
| `vue_frontend/src/components/Navbar.vue` | L147–148, L172–173 | 桌面與行動側邊欄品牌文字與 `alt` |
| `vue_frontend/src/views/LoginView.vue` | L49 | 登入標題改為 Nyxia 品牌文案 |
| `vue_frontend/src/components/PwaStatus.vue` | L94–95, L142, L167 | 安裝與更新提示文案 |
| `vue_frontend/src/components/QrCodeDialog.vue` | L94 | 手機掃碼開啟提示文案 |
| `vue_frontend/src/components/RemoteAccess.vue` | L182 | 頁首標題改為 `Nyxia 遠端存取` |
| `vue_frontend/src/components/settings/BookmarkletPanel.vue` | L46, L55, L75, L89 | 書籤工具說明與按鈕文案 |
| `vue_frontend/src/components/settings/DesktopWindowSettingsPanel.vue` | L76, L158, L219 | 桌面視窗設定說明與重啟確認標題 |
| `vue_frontend/src/components/settings/ExtensionDownloadPanel.vue` | L25, L28 | 擴充功能顯示名稱（ZIP 下載檔名屬中風險，須與打包腳本同步） |
| `vue_frontend/src/components/settings/StorageDataPanel.vue` | L168, L177, L188, L217, L229, L396 | 路徑範例 placeholder 與環境變數說明（`NASSAV_VIDEO_DIR` 說明可同步標註 `NYXIA_VIDEO_DIR`） |
| `vue_frontend/src/views/InsightsView.vue` | L193, L210 | Wrapped 分享圖標題（`Nyxia Replay` / `Nyxia · YYYY Wrapped`）與匯出檔名 `nyxia-*.png` |
| `vue_frontend/src/views/XVideosView.vue` | L63 | 說明文案中的擴充功能顯示名稱 |

### 2.4 桌面端 UI 顯示文案

| 檔案 | 行號 | 修改內容 |
| --- | --- | --- |
| `desktop/src/renderer/splash.html` | L6, L11, L18, L26, L72 | 視窗標題、啟動中心標頭、介紹文案與啟動按鈕（L69 預設帳號 `nassav` 提示須與實際設定一致） |
| `desktop/src/main/main.ts` | L192, L203, L332, L336, L341 | 資料夾選擇對話框標題、系統匣 Tooltip 與選單項目 |
| `desktop/src/main/service-manager.ts` | L23, L59 | 啟動進度提示文字 |
| `desktop/src/main/native-stack-manager.ts` | L94, L108 | Runtime 缺失與連接埠占用錯誤提示 |
| `desktop/src/main/local-gateway.ts` | L51, L164 | 閘道尚未就緒與桌面匯入提示文字 |

### 2.5 文件與專案說明

- 根目錄：`README.md`、`README.en.md`、`CHANGELOG.md`（保留 `TECHNICAL_DEBT_AUDIT.md` 歷史稽核紀錄與原始作者來源聲明）
- 文件目錄：`docs/*.md`、`docs/ai/*.md`
- 子專案文件：`django_backend/README.md`、`vue_frontend/README.md`、`remote-access/README.md`

---

## 3. 中風險項目（套件中繼資料、環境變數相容層、服務識別與擴充功能）

此類變更涉及設定讀取、服務日誌、套件中繼資料或跨模組連動，必須提供向下相容機制並同步更新相關測試。

### 3.1 環境變數 `NYXIA_*` 優先、`NASSAV_*` Fallback（共 51 個變數）

建議於後端建立統一讀取函式（例如 `env_get("NYXIA_...", "NASSAV_...", default)`），確保新前綴優先且完整相容既有 `NASSAV_*` 設定：

- **核心與設定**：`NASSAV_CONFIG_PATH`、`NASSAV_ENV_PATH`、`NASSAV_OPERATOR_USERNAME`、`NASSAV_SECURE_COOKIES`、`NASSAV_COMPOSE_DB_MODE`
- **儲存目錄與媒體**：`NASSAV_DATA_DIR`、`NASSAV_RESOURCE_DIR`、`NASSAV_VIDEO_DIR`、`NASSAV_VIDEO_HOST_DIR`、`NASSAV_XVIDEO_DIR`、`NASSAV_XVIDEO_META_DIR`、`NASSAV_PHOTO_SOURCE_DIR`、`NASSAV_VIDEO_FASTSTART`、`NASSAV_XVIDEO_WATCH`
- **字幕引擎**：`NASSAV_SUBTITLE_PYTHON`、`NASSAV_SUBTITLE_DATA_DIR`、`NASSAV_SUBTITLE_GPU_LOCK_DIR`、`NASSAV_SUBTITLE_MODEL_LIFECYCLE`、`NASSAV_SUBTITLE_OLLAMA_BINARY`、`NASSAV_SUBTITLE_OLLAMA_MODELS`、`NASSAV_ASR_BACKEND`、`NASSAV_ASR_CUDA_RUNTIME`、`NASSAV_DIAGNOSTIC_LEGACY_RECOVERY`
- **API / Worker / MCP**：`NASSAV_API_HOST`、`NASSAV_API_PORT`、`NASSAV_WORKER_DEFAULT_NAME`、`NASSAV_WORKER_SCRAPE_NAME`、`NASSAV_WORKER_DOWNLOAD_NAME`、`NASSAV_MCP_TOKEN`、`NASSAV_MCP_PUBLIC_URL`
- **前端 Vite**：`NASSAV_VITE_BACKEND_URL`、`NASSAV_VITE_HOST`
- **桌面與原生建置**：`NASSAV_LAN_ACCESS`、`NASSAV_DESKTOP_VERSION`、`NASSAV_BOOTSTRAP_PASSWORD`、`NASSAV_BACKEND_PYTHON_ROOT`、`NASSAV_REDIS_ROOT`、`NASSAV_FFMPEG_EXE`、`NASSAV_BYPARR_ROOT`、`NASSAV_BYPARR_PYTHON_ROOT`、`NASSAV_BYPARR_BROWSER_CACHE`、`NASSAV_BYPARR_CONTAINERIZED`
- **遠端存取（已實作相容）**：`NASSAV_REMOTE_APP_ORIGIN`、`NASSAV_REMOTE_BACKEND`、`NASSAV_REMOTE_PORT`、`NASSAV_SIGNALING_ADMIN_TOKEN`、`NASSAV_SIGNALING_ORIGIN`
- **測試與 Compose**：`NASSAV_IMAGE_TAG`、`NASSAV_EXTERNAL_TESTS`、`NASSAV_OLLAMA_TESTS`、`NASSAV_EXIT_CODE`

> [!NOTE]
> `django_backend/nassav/storage_paths.py` 在寫回 `.env` 時需謹慎處理鍵名（若 `.env` 原有 `NASSAV_*` 應維持或雙寫），避免既有桌面端或 Compose 腳本讀取失效。

### 3.2 後端顯示識別與 CLI

- `django_backend/django_project/settings.py`：OpenAPI `TITLE` / `DESCRIPTION`（L329–330）、暴露檢查錯誤訊息（L60, L71），以及日誌格式前綴 `[Nyxia]`。
- `django_backend/django_project/mcp_server.py`：`WWW-Authenticate` realm（L38）與 MCP Server 名稱 `"Nyxia Library"`（L50）。
- `django_backend/nassav/apps.py`：僅可將 `verbose_name`（L8）更新為 `"Nyxia Backend"`，**禁止修改 `name = "nassav"`**。
- `django_backend/nassav/access.py`：`Session realm="Nyxia"`（L22）。
- `django_backend/nassav/xvideo/sidecar.py`：L188 footer 文案更新前須確認既有 HTML 解析邏輯是否依賴該字串。
- `django_backend/pyproject.toml`：L4 `description` 更新；L29–33 `[project.scripts]` 可新增 `nyxia-*` 別名並保留 `nassav-*` 舊指令相容。

### 3.3 套件中繼資料（`package.json`）

- `vue_frontend/package.json`：`name`（`nassav-frontend` → `nyxia-web`，`private: true`）。
- `remote-access/package.json`：`name`（`nassav-remote-access` → `nyxia-connect`，`private: true`）。
- `desktop/package.json`：`description` 與 `author` 為低風險；但 `name`、`productName`、`appId`、`artifactName` 屬高風險，見第 4 節。

### 3.4 瀏覽器擴充功能與啟動腳本

- `TwitterMediaHarvest/src/manifest.json`（L3–4）、`directory-download.html`（L5, L9）、`index.html`（L16）：可更新顯示名稱為 `Nyxia : X 下載器`。內部 `directoryMessages.ts` 通訊協定建議保留。
- `scripts/package-media-harvest.ps1` 與 `ExtensionDownloadPanel.vue`：若變更 ZIP 產物檔名須同步更新下載 URL 與測試。
- `scripts/dev-local.ps1`：視窗標題與提示文字可更新；L42 `$StateDir`（`%LOCALAPPDATA%\nassav-dev`）與 L200 `com.docker.compose.project=nassav` 須與現有 Compose/本機環境保持相容。
- `scripts/start-nassav.bat`：建議保留並可新增 `start-nyxia.bat`。
- 各子專案測試（`vue_frontend/tests/*`、`desktop/tests/*`、`django_backend/tests/*`、`remote-access/tests/*`）中斷言舊品牌顯示文字的案例須同步調整。

---

## 4. 高風險項目與刻意保留清單

下列項目直接關聯本機資料、資料庫、認證、快取或開源授權，**未經使用者明確確認前一律不變更**：

| 項目 | 涉及位置 | 風險說明 | 建議策略 |
| --- | --- | --- | --- |
| **Electron `appId`、`productName` 與資料目錄** | `desktop/package.json` (L39–40, L63)、`desktop/src/main/runtime-config.ts` (L26) | `productName` 直接決定 Electron `userData`（`%APPDATA%\NASSAV`，內含登入 Cookie、localStorage、收藏佇列、IndexedDB 與 `nyxia-remote-host` partition）；`appRoot` 寫死 `%LOCALAPPDATA%\NASSAV`（內含 `desktop.json`、`.env`、`db/db.sqlite3`）；更改 `appId` 會導致 NSIS 安裝成第二個獨立程式並遺失既有資料。 | **待使用者確認**：預設保留 `appId: io.nassav.desktop`、固定 `userData` 路徑與 `%LOCALAPPDATA%\NASSAV`（或採舊目錄存在即沿用），僅更新視窗標題與執行檔顯示名稱。 |
| **Django App、資料表與 Redis Key** | `django_backend/nassav/`、`settings.py` (L122, L172, L348–350, L468–504)、`migrations/`、`storage-locations.json` | 牽涉 30+ migrations、資料表名稱 `nassav_*`、Celery task 路徑與 Redis `KEY_PREFIX`。 | **永久保留**：不更名 `nassav` App、資料表、Task 路徑與既有機台絕對路徑設定。 |
| **API、WebSocket 與 Nginx 路由** | `urls.py`、`vue_frontend/src/api/index.js`、`nginx.conf`、`local-gateway.ts`、`pwa/*.js`、`remote-access/agent/*` | `/nassav/api/*`、`/nassav/ws/tasks/`、`/nassav/desktop/import/saved-playback-queues.json` 貫穿前後端、PWA 與遠端代理。 | **永久保留**：維持所有路由與端點路徑不變。 |
| **瀏覽器儲存、SW 與內部事件** | `localStorage`、`sessionStorage`、`IndexedDB` (`nassav-remote`)、`CacheStorage` (`nassav-shell-*`)、`window.nassavDesktop`、WebRTC `nassav-api`、`nassav:*` 事件 | 更改 Key 或 IndexedDB 名稱會重置使用者偏好、收藏佇列、訂閱狀態與遠端裝置配對。 | **永久保留**：不更改既有儲存 Key、DB 名稱與內部事件名稱。 |
| **Docker Compose 與預設帳號** | `compose.yaml` (L1, L6, L13, L206)、`compose.postgres.yaml` (L12–13) | `name: nassav`、`nassav-backend` / `nassav-frontend`、預設管理員帳號 `nassav`、`DB_NAME=nassav`、`DB_USER=nassav`。 | **待使用者確認**：建議維持原預設值以確保既有容器、資料庫與登入帳號無縫相容。 |
| **Cloudflare Worker 名稱** | `remote-access/cloud/wrangler.jsonc` (L2) | 目前為 `nassav-remote-signal`，但 `worker.js` 與 `settings.mjs` 已使用 `nyxia-remote-signal`。 | **待使用者確認**：確認線上海外 Worker 實際名稱後決定是否調整。 |
| **開源授權與著作權聲明** | 根目錄 `LICENSE`、`TwitterMediaHarvest/` | `LICENSE` 含 `HACHI_tw`、`Florenz0707`、`Satoing` 版權聲明；`TwitterMediaHarvest/` 採 MPL-2.0 授權。 | **強制保留**：完整保留所有授權與原作者聲明，並於 README 補充擴充功能上游出處。 |

---

## 5. 分階段遷移計畫與待確認事項

### 5.1 後續執行階段

1. **Phase 2 — 建立安全基準**：確認工作區 29 個未提交變更處理方式後，建立遷移分支與 Git 還原點；記錄改名前的 Build / Lint / Type Check / 測試基準，並備份資料庫與設定（不納入 Git）。
2. **Phase 3 — 中央品牌管理**：建立前端中央 `BRAND` 設定模組，保留現有圖示並標記待替換。
3. **Phase 4 — 前端品牌更新**：套用 `BRAND` 更新標題、側邊欄、登入、PWA、設定頁與 Insights/Replay 文案，維持所有既有布局與互動。
4. **Phase 5 — 後端與技術識別更新**：實作 `NYXIA_*` 優先、`NASSAV_*` fallback 的環境變數層，更新服務顯示名稱、日誌與文件。
5. **Phase 6 — 持久化與相容性驗證**：驗證資料庫、瀏覽器儲存、播放紀錄、遠端配對與桌面升級路徑。
6. **Phase 7 — 專案文件、回歸測試與交付報告**：更新 README / CHANGELOG / 文件，執行全套測試與 `pre-commit run -a`，產出 `docs/rebranding-report.md`。

### 5.2 待使用者確認的 5 個關鍵決策

1. **工作區現有 29 個未提交變更**：請問要先由您提交／整理，或直接保留並在目前狀態上建立遷移分支？
2. **Electron 桌面版識別與資料目錄**：是否維持 `appId: "io.nassav.desktop"`、固定 `userData` 路徑與 `%LOCALAPPDATA%\NASSAV` 以確保無痛升級，僅將對外顯示名稱與執行檔／安裝程式改為 `Nyxia`？
3. **Docker Compose 與預設帳號**：`compose.yaml` 的專案名 `nassav`、映像檔名與預設管理員帳號 `nassav`，是否維持原樣以保向下相容？
4. **Cloudflare Worker 名稱**：`remote-access/cloud/wrangler.jsonc` 中的 `nassav-remote-signal` 與 `worker.js` 中的 `nyxia-remote-signal` 不一致，請問實際部署使用的是哪一個名稱？
5. **品牌視覺與標語**：是否沿用現有介面配色與 `brand-mark.png` / `favicon`（標記待替換），僅先更新文字與建立中央 `BRAND` 設定，並採用 `Your Private Media Universe` / `私人媒體管理平台`？

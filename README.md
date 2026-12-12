# NASSAV — 自託管多媒體與 AV 資源管理系統

基於 **Django、Celery、Vue 3、Electron 與 WebRTC** 打造的個人自託管多媒體工作台，由 [HACHI_tw](https://github.com/huangian960209-design/NASSAV) 獨立維護與持續開發。

本專案最初基於開源專案 [Satoing/NASSAV](https://github.com/Satoing/NASSAV) 與 [Florenz0707/NASSAV](https://github.com/Florenz0707/NASSAV) 延伸演進，現已擴展為結合 **Web / Windows 免 Docker 桌面版、多源刮削與非同步下載、本機 AI 字幕、觀看洞察、X 影片庫、照片庫、WebRTC 遠端存取與 MCP 介面** 的完整自託管媒體系統。

---

## 核心功能與目前進度

### 1. 資源管理、多源刮削與非同步下載

- **多來源取得與刮削**：支援 AVID 單筆／批次新增、多來源適配（MissAV、Jable 等）、JavBus 封面與演員頭像抓取、細粒度重新整理（獨立控制 m3u8、元資料、翻譯）。
- **瀏覽器抓取層（Byparr）**：整合固定版本的 Byparr 3.0.4 處理雲端防護頁面，支援逐來源設定抓取順序（MissAV 預設瀏覽器優先、Jable 預設直連優先）與 Cookie 管理。
- **非同步任務與即時通知**：三個獨立 Celery 佇列（`default`、`scrape`、`download`）加上單一 Beat 排程器；透過 Django Channels WebSocket 即時推送刮削與下載進度，並具斷線重連與輪詢補償。
- **多維度分類與整理**：支援依演員（含自填中英文名、生日／身材資料、頭像裁切）、分類、發行商、系列、自訂地區、星級評分（1–4 星）、時間戳筆記、觀看／收藏狀態與自訂收藏清單（含精華片段起訖秒數）管理。
- **AI 標題翻譯**：整合本機 Ollama 將日文標題翻譯為中文並自動清洗格式。
- **儲存與維護**：支援多儲存位置管理、容量統計（含硬連結去重工具 `scripts/disk_usage.py`）、FFprobe 媒體探測、定時備份與還原命令。

### 2. 播放體驗與觀看洞察

- **高效能本機串流**：支援 HTTP Range 定位、預讀（Lookahead）、觀看進度同步與時間軸標記列。
- **多元播放介面**：提供標準播放、劇院模式、四格同步劇院、已下載短片流（Reel）、播放牆與篩選輪盤、本機收藏播放佇列與卡片懸停預覽。
- **觀看洞察與年度回顧**：記錄播放事件、觀看會話、片段熱度、每日統計、定期／年度回顧報告與成就紀錄。
- **個人化推薦與隨機挑選**：內建多策略推薦引擎（本地高頻偏好召回、外部搜尋頁面快取、封面代理快取、推薦回饋與 AVID 封鎖清單），並提供隨機挑選功能。

### 3. 本機 AI 字幕系統（Windows 本機引擎）

- **語音辨識（ASR）**：整合 Whisper 辨識引擎，支援 CUDA GPU 加速與資源鎖定、零長度片段相容、局部時間戳重試、視窗快取與中斷斷點恢復（Checkpoints）。
- **本機翻譯與快取**：支援預設本機翻譯與 Ollama `hy-mt3` 上下文翻譯（日譯繁中），附帶 SQLite 階段快取（`draft` / `refine` / `final`）與品質驗證。
- **智慧分段與字幕管理中心**：提供智慧分段、後製與版本還原、標點換行排版、UTF-8 SRT 手動匯入／語言切換，以及人物詞庫（搜尋、篩選、合併、排除與角色字幕著色）。

### 4. 擴充媒體庫、桌面端與遠端存取

- **Windows 免 Docker 桌面版（`desktop/`）**：基於 Electron 封裝的獨立安裝包，內建 Redis、Byparr、Django API、三個 Celery Worker、FFmpeg、N_m3u8DL-RE 與新版側邊欄 Vue UI，免安裝 Docker 即可本機啟動。
- **首頁資訊流與照片庫**：新版側邊欄整合寬版首頁資訊流（最近加入、精選、繼續觀看），並提供獨立照片庫（`/photos`、收藏、相簿、最近檢視）。
- **X（Twitter）影片庫與瀏覽器擴充功能**：支援本機 X 影片掃描、側車 HTML 解析、創作者／標籤分類與自適應橫直式詳情頁；倉庫內附 Media Harvest 擴充功能原始碼（`TwitterMediaHarvest/`）。
- **WebRTC P2P 遠端存取（`remote-access/`）**：免公網暴露本機後端即可透過手機／平板連線存取，採用 P-256 簽章驗證、Cloudflare Worker + Durable Object 信令、Service Worker 2 MiB 分段媒體代理，並在系統設定提供八步設定精靈。
- **跨裝置與 AI 整合**：支援響應式手機／平板介面、PWA 安裝，以及可選的唯讀 MCP 伺服器（供 AI 助理查詢本地片庫與觀看紀錄）。

### 目前實作與驗收狀態

| 項目 | 目前狀態 | 說明與參考文件 |
| --- | --- | --- |
| Web 核心管理／刮削／下載／推薦 | 已完成 | 單一使用者 Session + CSRF + WebSocket 保護，詳見 [專案品質與邊界](docs/project-quality.md) |
| Windows 免 Docker 桌面版（Electron） | 已可用 | 內嵌完整執行期與啟動管理，詳見 [Windows 桌面版說明](docs/desktop-windows.md) |
| 本機 AI 字幕（辨識／翻譯／詞庫） | 已可用（Windows） | 支援 CUDA、斷點恢復與人物著色，詳見 [本機 AI 字幕](django_backend/doc/subtitles.md) |
| 觀看洞察、首頁資訊流、照片庫、X 影片庫 | 已可用 | 已整合至新版桌面側邊欄宿主，詳見 [UI 定位索引](docs/ai/UI_MAP.md) |
| WebRTC 遠端存取 | 本機可驗證 | 正式公網部署與行動端驗收持續進行，詳見 [遠端存取說明](docs/remote-access.md) |
| PostgreSQL 資料庫切換 | 開發庫已匯入 | 預設仍為 SQLite；業務回歸與正式切換待完成，見 [遷移計畫](django_backend/doc/postgresql-migration-plan.md) |
| Byparr 正式環境驗收 | 本機已切換 | P4/P5 正式壓力與回滾演練待完成，見 [驗收紀錄](django_backend/doc/byparr-rollout-validation.md) |

---

## 介面與主要頁面

新版前端（預設 `pnpm run dev/build/preview`）採用側邊欄導覽宿主，整合以下核心介面：

| 頁面／模組 | 主要功能 | 對應文件／入口 |
| --- | --- | --- |
| **首頁資訊流**（`/`） | 為我推薦、最近加入、我的精選、繼續觀看、X 影片貼文與右側任務中心 | [首頁資訊流](docs/home-feed.md) |
| **資源庫與多維度分類**（`/resources`、`/resources/actors`、`/resources/genres`、`/resources/publishers`、`/resources/series`、`/resources/collections`） | 進階搜尋、地區與狀態篩選、盲盒抽選、輪盤、批次操作與收藏清單管理 | [前端說明](vue_frontend/README.md) |
| **資源詳情與字幕中心**（`/resource/:avid`） | 內建播放器、星級評分與時間戳筆記、進度同步、劇院模式、AI 字幕與人物詞庫 | [字幕管理中心](docs/subtitle-center.md) |
| **播放牆、推薦與下載**（`/wall`、`/recommendations`、`/downloads`、`/add`） | 播放牆篩選輪盤、隨機播放、播放佇列、個人化推薦與批次新增／下載管理 | [推薦系統](django_backend/doc/recommendation.md) |
| **觀看洞察**（`/insights`） | 有效播放時數、觀看趨勢圖、內容偏好分布、片段熱度、2026 Wrapped 年度回顧與成就 | [觀看洞察設計](django_backend/doc/video-insights.md) |
| **照片庫與 X 影片**（`/photos`、`/x/:videoId`） | 獨立四欄瀑布流照片庫（全部／收藏／相簿）與自適應橫直式 X 影片詳情頁 | [照片庫](docs/photo-library.md) |
| **系統設定與遠端存取**（`/settings`） | 通用設定、時間訓練、書籤小工具、擴充功能、Cookie 管理、儲存資料與遠端存取精靈 | [遠端存取 UI](docs/remote-access-ui.md) |

### 介面預覽

> 以下截圖取自最新側邊欄介面（為符合開源展示規範，影片封面與照片已做高斯模糊處理）。

| 首頁資訊流（`/`） | 資源庫（`/resources`） |
| --- | --- |
| ![首頁資訊流](vue_frontend/public/preview/home.png) | ![資源庫](vue_frontend/public/preview/resource.png) |

| 資源詳情頁（`/resource/:avid`） | 觀看洞察（`/insights`） |
| --- | --- |
| ![資源詳情頁](vue_frontend/public/preview/resourceDetail.png) | ![觀看洞察](vue_frontend/public/preview/insights.png) |

| 照片庫（`/photos`） | 系統設定（`/settings`） |
| --- | --- |
| ![照片庫](vue_frontend/public/preview/photos.png) | ![系統設定](vue_frontend/public/preview/settings.png) |

---

## 系統架構與專案結構

```text
NASSAV/
├── django_backend/          # Django + DRF + Channels + Celery 後端、AI 字幕引擎、X 影片庫與 MCP 服務
├── vue_frontend/            # Vue 3 + Vite + Pinia + Tailwind 前端與新版側邊欄增量模組（insights/home-feed/photo-library）
├── desktop/                 # Electron Windows 桌面應用（內嵌執行期管理、HTTP/WS Gateway 與安裝包腳本）
├── remote-access/           # WebRTC P2P 遠端存取 Agent、Cloudflare Worker 信令與桌面整合
├── TwitterMediaHarvest/     # X（Twitter）媒體下載瀏覽器擴充功能原始碼（MPL-2.0）
├── scripts/                 # 本機啟動（dev-local.ps1）、全倉檢查（run-check.mjs）、容量統計與擴充功能打包腳本
├── docs/                    # 系統設計、桌面版、遠端存取、字幕中心、照片庫與跨 Agent AI 開發索引（docs/ai/）
├── compose.yaml             # 預設全棧 Docker Compose（SQLite + Redis + Byparr + 三個 Celery Worker + Nginx）
├── compose.postgres.yaml    # 外部 PostgreSQL 覆蓋設定
└── compose.gpu.yaml         # GPU / Ollama 覆蓋設定
```

### 技術棧一覽

- **後端**：Python `>=3.12`（`uv`）、Django、Django REST Framework、Channels（Daphne / Uvicorn）、Celery + Redis、`curl-cffi`、Byparr 3.0.4、`drf-spectacular`、SQLite（預設）／PostgreSQL（可選 `psycopg`）。
- **前端**：Vue 3、Vite 5、Pinia、Vue Router、Axios、Tailwind CSS v4（`pnpm`）。
- **桌面與遠端**：Electron 38 + TypeScript、Node.js `>=22` + `ws`、Cloudflare Workers + Durable Objects。
- **安全與存取邊界**：單一使用者 Django Session 驗證業務 API 與 WebSocket，寫入請求強制校驗 CSRF，WebSocket 校驗 Origin；本機與桌面版不可與 Compose 同時寫入同一份 SQLite。

---

## 快速開始

### 方式一：Windows 免 Docker 桌面版（推薦一般本機使用）

直接透過 `desktop/` 建置或執行安裝包（`NASSAV-Setup-0.2.0.exe`），內建所有必要服務，無需安裝 Docker Desktop：

1. 啟動 NASSAV，選擇影片儲存目錄並設定管理員密碼（管理員帳號預設 `nassav`）。
2. 等待啟動畫面完成資料庫遷移與內建服務健康檢查。
3. 登入後即可開始使用。完整建置、同步與除錯步驟見 [Windows 桌面版說明](docs/desktop-windows.md)。

### 方式二：Docker Compose 全棧部署

預設 Compose 使用 SQLite，包含前端 Nginx 閘道、API、Redis、Byparr 與三個獨立 Worker。首次部署請先依 [Compose 部署說明](django_backend/doc/compose-deployment.md) 準備 `.env`、設定檔與資料目錄，再於倉庫根目錄執行：

```bash
docker compose config --quiet
docker compose up -d --build
docker compose exec api python manage.py createsuperuser --username nassav
```

- 預設僅監聽 `127.0.0.1:9780`；遠端存取建議透過同源 HTTPS 反向代理，並依部署說明設定可信 Host、CSRF 與安全 Cookie。
- Beat 排程器於 `scheduler` profile 中啟用，全系統僅執行單一實例。
- 外部 PostgreSQL 模式需搭配密碼 secret 與 `compose.postgres.yaml`，詳見 [外部 PostgreSQL 設定](django_backend/doc/compose-deployment.md#外部-postgresql可选)。

### 方式三：本機開發與驗證

- **Windows 一鍵本機啟動**：於倉庫根目錄執行 `.\scripts\dev-local.ps1`（參數與注意事項見 [Windows 本機開發指南](docs/local-dev-windows.md)）。
- **分別啟動前後端**：參照 [後端本地開發](django_backend/README.md)（`uv`）與 [前端本地開發](vue_frontend/README.md)（`pnpm`），Vite 開發伺服器預設透過同源代理轉發 `/nassav/api/` 與 `/nassav/ws/`。
- **程式碼品質與測試**：
  - 根目錄：`pre-commit run -a`（透過 `scripts/run-check.mjs` 呼叫後端編譯、前端建置、前端 JS 測試與 ESLint）
  - 後端：`cd django_backend && uv run pytest tests/ -v`
  - 前端：`cd vue_frontend && pnpm run check`
  - 桌面端：`cd desktop && corepack pnpm run check`
  - 遠端存取：`cd remote-access && pnpm run test`
  - 完整指令索引見 [驗證與除錯指令](docs/ai/COMMANDS.md)。

---

## 文件導覽

### 子專案入口

| 文件 | 說明 |
| --- | --- |
| [後端開發說明](django_backend/README.md) | Django + Celery + Channels 本機開發、指令入口與測試說明 |
| [前端開發說明](vue_frontend/README.md) | Vue 3 + Vite 新版側邊欄入口、介面預覽、代理設定與檢查指令 |
| [遠端存取部署說明](remote-access/README.md) | WebRTC P2P Agent、Cloudflare Worker 信令與 HTTPS PWA 部署流程 |
| [Media Harvest 擴充功能](TwitterMediaHarvest/README.md) | X（Twitter）媒體下載擴充功能原始碼說明（MPL-2.0） |

### 核心架構、介面與資料庫

| 文件 | 說明 |
| --- | --- |
| [後端介面與 WebSocket](django_backend/doc/interface.md) | REST API 端點、Session/CSRF 登入驗證與即時任務 WebSocket 協定 |
| [資料庫與備份說明](django_backend/doc/database.md) | ORM 資料表 Schema、SQLite／PostgreSQL 模式、備份與還原策略 |
| [啟動設定契約](django_backend/doc/configuration-contract.md) | `config.yaml`、`.env` 與環境變數優先順序及啟動驗證規則 |
| [代理路由設定](django_backend/doc/proxy-routing.md) | 頁面抓取、Byparr 與下載器（`N_m3u8DL-RE`）的獨立代理分流規則 |
| [業務模組邊界](django_backend/doc/p5-domain-boundaries.md) | 資源刮削、下載與推薦三大領域的職責切分與相容約束 |
| [專案品質與運行邊界](docs/project-quality.md) | 存取控制、SQLite 單寫入邊界、驗證範圍與目前驗收狀態 |

### 功能專題設計

| 文件 | 說明 |
| --- | --- |
| [推薦系統設計](django_backend/doc/recommendation.md) | 推薦器／策略分層、本地偏好召回、回饋學習、封面快取與屏蔽清單 |
| [本機 AI 字幕引擎](django_backend/doc/subtitles.md) | Whisper CUDA 辨識、`hy-mt3` 上下文翻譯、SQLite 階段快取與引擎安裝 |
| [字幕管理中心 UI](docs/subtitle-center.md) | 字幕面板操作、人物詞庫、角色著色、合併與排除規則 |
| [觀看洞察與年度回顧](django_backend/doc/video-insights.md) | 播放事件收集、統計語義、片段熱度、年度回顧與資料清理 |
| [首頁影片資訊流](docs/home-feed.md) | 新版首頁寬版資訊流、快速操作卡片與清單快取設計 |
| [照片庫](docs/photo-library.md) | 獨立照片索引、收藏、相簿與側邊欄切換入口 |
| [MCP 影片庫串接](django_backend/doc/mcp-connector.md) | 可選唯讀 Streamable HTTP MCP 伺服器、Bearer Token 驗證與外部連線 |

### 部署、桌面端、行動端與遠端存取

| 文件 | 說明 |
| --- | --- |
| [Windows 免 Docker 桌面版](docs/desktop-windows.md) | Electron 安裝包、內建服務、6 階段啟動畫面、區域網路與資料匯入 |
| [新版桌面前端整合](docs/desktop-insights.md) | 新版側邊欄宿主整合流程、增量更新安裝器與回退說明 |
| [Windows 本機開發指南](docs/local-dev-windows.md) | `scripts/dev-local.ps1` 一鍵本機啟動、Byparr／Ollama 準備與硬連結容量統計 |
| [全棧 Docker Compose 部署](django_backend/doc/compose-deployment.md) | SQLite／PostgreSQL Compose 編排、GPU／Ollama Profile 與反向代理需求 |
| [宿主机行程管理](django_backend/doc/host-processes.md) | Linux `systemd` 執行 API、三個 Worker 與單一 Beat 的服務範例 |
| [遠端存取架構與進度](docs/remote-access.md) | WebRTC DataChannel、P-256 簽章、權限邊界與 2 MiB Range 播放設計 |
| [桌面遠端存取使用指南](docs/remote-access-user-guide.md) | 系統設定八步精靈操作、背景常駐選項、安全儲存與診斷對照 |
| [遠端存取 UI 與樣式排查](docs/remote-access-ui.md) | 遠端存取六分頁功能對照、樣式隔離與更新驗證要點 |
| [PWA 部署與驗證](docs/pwa.md) | Service Worker 外殼快取策略、私有 HTTPS 要求與 iOS／Android 安裝 |
| [Media Harvest 本機套件下載](docs/media-harvest-download.md) | Chrome／Edge 擴充功能一鍵打包、本機資料夾下載與推文側車 HTML 匯出 |

### 測試、腳本與除錯工具

| 文件 | 說明 |
| --- | --- |
| [後端測試套件總覽](django_backend/tests/README.md) | pytest 執行方式、外站測試開關、存取隔離與各模組測試分類 |
| [維護腳本用法說明](django_backend/scripts/README.md) | 批次翻譯、元資料補齊、頭像修復、標籤映射與基準測試腳本參數 |
| [可執行腳本清單](django_backend/doc/script-inventory.md) | 活動腳本、Django 管理命令、測試腳本與已退役入口盤點 |
| [除錯與測試端點](django_backend/doc/debug.md) | 開發除錯 API、來源診斷案例與問題排查紀錄 |

### 遷移計畫與階段驗收紀錄

| 文件 | 說明 |
| --- | --- |
| [PostgreSQL 遷移計畫](django_backend/doc/postgresql-migration-plan.md) | SQLite 轉 PostgreSQL 的分階段演練、備份還原與停寫切換計畫 |
| [Byparr 驗收與回滾紀錄](django_backend/doc/byparr-rollout-validation.md) | Byparr 本機切換結果、P4/P5 待補門檻與回滾程序（另見 [遷移計畫](django_backend/doc/byparr-migration-plan.md)、[試跑紀錄](django_backend/doc/byparr-trial-results.md)、[Cloudflare 替代調研](django_backend/doc/cloudflare-alternatives.md)） |
| [非同步刮削計畫與驗證](django_backend/doc/async-scraping-compose-plan.md) | 非同步刮削與進度通道規劃（[P1](django_backend/doc/async-scraping-p1-validation.md) · [P2](django_backend/doc/async-scraping-p2-validation.md) · [P3](django_backend/doc/async-scraping-p3-channel-evaluation.md) · [P4](django_backend/doc/async-scraping-p4-validation.md)） |
| [本機 AI 字幕階段驗收報告](django_backend/doc/subtitle-cuda-report.md) | Whisper CUDA 驗收紀錄（另見 [Phase 1/2 診斷](django_backend/doc/subtitle-phase12-report.md) · [Phase 4A 模型生命週期](django_backend/doc/subtitle-phase4a-report.md) · [Phase 4B/4C 時間證據與斷點](django_backend/doc/subtitle-phase4bc-report.md) · [Phase 5 翻譯效能](django_backend/doc/subtitle-phase5-report.md)） |

### AI 協作規範與開發索引

| 文件 | 說明 |
| --- | --- |
| [倉庫級開發規範（AGENTS.md）](AGENTS.md) | 跨 AI Agent 共用開發、UI 設計系統、測試與提交流程規範（另見 [後端規範](django_backend/AGENT.md) · [前端規範](vue_frontend/AGENT.md) · [擴充功能規範](TwitterMediaHarvest/AGENTS.md)） |
| [AI 開發索引入口](docs/ai/README.md) | 按任務快速導航：[目錄地圖](docs/ai/PROJECT_MAP.md) · [架構邊界](docs/ai/ARCHITECTURE.md) · [功能測試定位](docs/ai/FEATURES.md) · [UI 定位](docs/ai/UI_MAP.md) · [指令速查](docs/ai/COMMANDS.md) · [專案現況](docs/ai/PROJECT_STATUS.md) · [搜尋排除](docs/ai/SEARCH.md) |

---

## 版本演進紀錄

### v3.0-dev（目前主線開發中）

#### 桌面端與部署體驗（Windows 免 Docker）

- **Electron Windows 桌面版（`desktop/`）**：推出獨立安裝包（`NASSAV-Setup-0.2.0.exe`），內嵌 Redis、Byparr、Django API、三個 Celery Worker、FFmpeg、N_m3u8DL-RE 與新版側邊欄 Vue UI，免安裝 Docker Desktop 即可一鍵本機運行。
- **啟動管理與故障復原**：提供 6 階段視覺化啟動畫面、首次初始化精靈（選擇儲存目錄與設定管理員密碼）、受管理服務監督與一鍵檢視日誌／重試復原機制。
- **新版側邊欄宿主與增量整合**：統一 `pnpm run dev/build/preview` 至新版側邊欄入口，並提供獨立增量安裝腳本（`install-insights-addon.mjs`、`install-insights-backend.mjs`）。

#### 本機 AI 字幕系統（Windows 本機引擎）

- **Whisper 語音辨識（ASR）**：支援 CUDA GPU 加速與資源鎖定、零長度片段與受限尾界相容、局部時間戳重試、視窗快取、兩層 PCM 切片重辨識，以及中斷增量恢復（Checkpoints）。
- **本機翻譯管線與快取**：支援 `local` 預設翻譯模型與本機 Ollama `hy-mt3`（`nassav-hymt3:1.8b-q4`）上下文日譯繁中，具備 SQLite 分階段快取（`draft` / `refine` / `final`）、品質檢查與失敗回退。
- **智慧分段、後製與字幕管理中心**：提供逐段時間證據匹配、標點與換行排版、後製與版本還原、UTF-8 SRT 手動匯入／語言切換，以及字幕單項滑動選擇器。
- **人物詞庫與角色著色**：新增單一編輯面板、搜尋與三段確認篩選、色票預覽、角色合併、每影片獨立候選排除（具原子寫入與版本鎖）與已載入字幕出現紀錄跳轉。

#### 觀看洞察與播放體驗升級

- **觀看洞察（`/insights`）**：新增播放事件追蹤、觀看會話、片段熱度統計、每日統計、定期／年度回顧報告與成就紀錄。
- **多元劇院與播放工具**：新增劇院模式、四格同步劇院、已下載短片流（Reel，支援音高調整）、播放牆與篩選輪盤、本機收藏播放佇列、卡片懸停預覽、時間軸標記列與跨裝置觀看進度同步。
- **串流與媒體效能**：強化 HTTP Range 串流、預讀（Lookahead）、影片 Faststart 處理與播放器離開時的錯誤提示清理。

#### 資源庫深化與擴充媒體庫

- **首頁資訊流**：新版首頁改為寬版影片資訊流（最近加入、精選、繼續觀看），保留捲動與清單快取並整合快速操作卡片。
- **X（Twitter）影片庫與擴充功能**：新增本機 X 影片掃描、側車 HTML 解析、創作者／標籤聚合與自適應橫直式詳情頁（`/x/:videoId`）；倉庫整合 `TwitterMediaHarvest/` 擴充功能原始碼與打包腳本。
- **照片庫（`/photos`）**：新增獨立於影片庫的照片索引，支援全部照片、收藏、相簿與最近檢視。
- **片庫元資料強化**：新增自訂收藏清單與精華片段（支援起訖秒數，同時支援 AV 與 X 影片）、發行商／系列／自訂地區管理、1–4 星評分與時間戳筆記、演員進階檔案（中英文名、生日、身高三圍、罩杯、頭像裁切上傳）、進階搜尋、相關作品推薦、隨機挑選、多儲存位置管理與硬連結去重容量統計（`scripts/disk_usage.py`）。

#### 遠端存取、行動端與 AI 生態

- **WebRTC P2P 遠端存取（`remote-access/`）**：免公網暴露本機後端，提供 loopback Agent、Cloudflare Worker + Durable Object 信令、P-256 簽章與公鑰釘選、裝置配對與獨立 Cookie Jar、Service Worker 2 MiB Range 媒體代理，以及系統設定內的六分頁／八步設定精靈。
- **行動端與 PWA**：新增手機／平板響應式排版、觸控回饋與 PWA 安裝支援。
- **唯讀 MCP 介面**：新增可選 MCP 伺服器（`django_project/mcp_server.py`），供 AI 助理安全查詢片庫、演員、分類與觀看紀錄。

#### 專案治理與獨立開源化

- **獨立開源倉庫**：建立獨立 GitHub 倉庫（`huangian960209-design/NASSAV`），補齊根目錄 MIT `LICENSE`、繁體中文 README 與上游專案致謝。
- **開發索引體系**：建立跨 AI Agent 專案知識與定位索引（`docs/ai/`）及完整專題文件。

### v2.4.0（2026-09-28）

- **單一使用者存取邊界**：業務 API 與任務 WebSocket 導入登入 Session、CSRF 與 Origin 校驗，前端支援會話過期處理與斷線輪詢補償。
- **部署與模組治理**：明確 SQLite 與外部 PostgreSQL 的 Compose 模式與三佇列 Worker，清理未使用的輔助腳本與舊參考目錄。

### v2.3.0（2026-09-28）

- **非同步資源刮削**：新增資源刮削任務與狀態查詢介面，透過 WebSocket 回報進度。
- **完整 Compose 部署與 PostgreSQL 選配**：新增全棧 Compose 編排、GPU／Ollama Profile、獨立下載／抓取代理路由與 PostgreSQL 備份還原命令。

### v2.2.0（2026-09-26）

- **Byparr 頁面抓取遷移**：導入固定 digest 的 Byparr 3.0.4 與統一瀏覽器抓取層，MissAV 預設瀏覽器優先、Jable 預設直連優先。

### v2.1.0（2026-04-17）

- **外部搜尋與快取**：新增演員／分類詳情頁的外部搜尋聚合（首期 Jable）、頁面級快取與 OpenAPI 互動文件。

### v2.0.0（2026-03-29）

- **推薦系統主鏈路**：新增 `RecommenderManager`、策略分層、推薦 API、封面代理快取與獨立推薦頁面。

### v1.0.0 – v1.4.0（早期基礎版本）

- 建立多源資源抓取、JavBus 元資料與頭像刮削、SQLite ORM 遷移、Celery 非同步下載、Ollama 標題翻譯、批次操作、演員／分類聚合、觀看／收藏狀態、行動端適配與無障礙支援。

---

## 授權條款

- 本專案主體採用 **MIT License** 開源，詳見根目錄 [LICENSE](LICENSE)。
- `TwitterMediaHarvest/` 子目錄為基於開源擴充功能改造之原始碼，維持其原有的 **Mozilla Public License 2.0 (MPL-2.0)** 授權條款，詳見 [TwitterMediaHarvest/LICENSE](TwitterMediaHarvest/LICENSE)。

## 致謝與上游來源

本專案的早期架構與基礎程式碼源自以下開源專案，特此致謝：

- [Satoing/NASSAV](https://github.com/Satoing/NASSAV)：NASSAV 原始開源專案（MIT License）。
- [Florenz0707/NASSAV](https://github.com/Florenz0707/NASSAV)：Django / Celery / Vue 重構版本之基礎程式碼。
- **Media Harvest（`TwitterMediaHarvest/`）**：X（Twitter）媒體下載瀏覽器擴充功能上游專案（MPL-2.0）。

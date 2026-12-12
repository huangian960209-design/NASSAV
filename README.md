<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="vue_frontend/public/favicon-dark.svg" />
  <source media="(prefers-color-scheme: light)" srcset="vue_frontend/public/favicon.svg" />
  <img src="vue_frontend/public/favicon.svg" alt="Nyxia Logo" width="84" />
</picture>

# Nyxia

**Your Private Media Universe**

私人媒體管理平台（原 NASSAV）

<p>
  <a href="LICENSE"><img src="https://img.shields.io/badge/License-MIT-7C3AED?style=flat-square" alt="License: MIT" /></a>
  <img src="https://img.shields.io/badge/Version-v3.0--dev-6D28D9?style=flat-square" alt="Version: v3.0-dev" />
  <img src="https://img.shields.io/badge/Platform-Windows%20%7C%20Docker-374151?style=flat-square" alt="Platform: Windows | Docker" />
  <img src="https://img.shields.io/badge/AI-Local%20Whisper%20%26%20Ollama-4B5563?style=flat-square" alt="AI: Local" />
  <a href="https://github.com/huangian960209-design/NASSAV/stargazers"><img src="https://img.shields.io/github/stars/huangian960209-design/NASSAV?style=flat-square&color=7C3AED&labelColor=1F2937" alt="GitHub Stars" /></a>
  <a href="https://github.com/huangian960209-design/NASSAV/forks"><img src="https://img.shields.io/github/forks/huangian960209-design/NASSAV?style=flat-square&color=6D28D9&labelColor=1F2937" alt="GitHub Forks" /></a>
</p>

<p>
  <strong>繁體中文</strong> · <a href="README.en.md">English</a>
</p>

<p>
  <a href="#核心功能">核心功能</a> ·
  <a href="#介面展示">介面展示</a> ·
  <a href="#快速開始">快速開始</a> ·
  <a href="#本機-ai-字幕系統">本機 AI 字幕</a> ·
  <a href="#系統架構與技術棧">系統架構</a> ·
  <a href="#開發進度與-roadmap">開發進度</a> ·
  <a href="#技術文件">技術文件</a>
</p>

</div>

---

**Nyxia**（原 **NASSAV**）是一套專為個人自託管場景打造的 AI 驅動私人媒體管理平台，結合 **Web、Windows 免 Docker 桌面版、多源刮削與非同步下載、本機 AI 字幕引擎、觀看洞察、照片庫、X 影片庫、WebRTC 遠端存取與唯讀 MCP 介面**。所有資料、媒體與 AI 推論皆保留在你自己的裝置上，由你完全掌控。

![Nyxia 首頁資訊流](vue_frontend/public/preview/home.png)

> *展示截圖取自最新側邊欄介面；為符合開源公開展示規範，影片封面與照片已做高斯模糊處理。*

---

## 核心功能

| 模組 | 產品特色與核心能力 |
| --- | --- |
| **智慧媒體管理** | 多來源刮削（含 Byparr 瀏覽器抓取層）、單筆與批次新增、Celery 非同步下載、Ollama 標題翻譯，以及依演員、分類、發行商、系列、地區、自訂收藏清單與精華片段組織媒體庫。 |
| **本機 AI 字幕** | Windows 本機 Whisper 語音辨識（支援 CUDA 與斷點恢復）、智慧斷句與時間快取、本機或 Ollama `hy-mt3` 上下文翻譯、人物詞庫與角色著色，並支援 UTF-8 SRT 匯入與版本還原。 |
| **沉浸式播放體驗** | HTTP Range 串流與預讀、劇院模式、四格同步劇院、已下載短片流（Reel）、播放牆與篩選輪盤、本機收藏播放佇列、星級評分與時間戳筆記，並支援跨裝置觀看進度同步。 |
| **觀看洞察與推薦** | 全本機規則驅動的觀看時長、片段熱度、內容偏好、年度 Wrapped 回顧與成就系統（無需外部 AI 或 API Key）；搭配多策略推薦引擎、回饋學習、屏蔽清單與隨機挑選。 |
| **跨裝置與擴充媒體庫** | 提供免 Docker 的 Electron Windows 桌面版、行動端響應式 UI 與 PWA 外殼、可選 WebRTC P2P 遠端存取，並整合獨立照片庫（`/photos`）與 X（Twitter）影片庫（附 Media Harvest 擴充功能原始碼）。 |
| **唯讀 AI 助理整合** | 內建可選 Streamable HTTP MCP 伺服器，使用獨立 Bearer Token 認證，讓外部 AI 客戶端安全唯讀查詢你的影片庫、演員、分類與觀看紀錄，不開放寫入與原 API 權限。 |

---

## 介面展示

| 資源庫與多維度篩選 | 資源詳情與時間戳筆記 |
| --- | --- |
| ![資源庫](vue_frontend/public/preview/resource.png) | ![資源詳情](vue_frontend/public/preview/resourceDetail.png) |
| 進階搜尋語法、地區與狀態篩選、盲盒抽選、輪盤與批次操作 | 內建播放、收藏／觀看狀態、星級評分、時間戳筆記與多源重新整理 |

| 本機 AI 字幕管理中心 | 播放牆與篩選輪盤（`/wall`） |
| --- | --- |
| ![本機 AI 字幕](vue_frontend/public/preview/subtitles.png) | ![播放牆](vue_frontend/public/preview/wall.png) |
| 字幕管理／AI 生成／進階設定、多語輸出、品質預設與智慧斷句 | 已下載影片多格視覺瀏覽、即時搜尋、篩選輪盤、重排與縮放控制 |

| 演員庫與條件篩選 | 自訂收藏清單與本機佇列 |
| --- | --- |
| ![演員庫](vue_frontend/public/preview/actors.png) | ![收藏清單](vue_frontend/public/preview/collections.png) |
| 依作品數與姓名排序，支援罩杯、年齡、身高多維度篩選與頭像顯示 | 雲端同步作品／精華片段清單，並區分本機專屬播放順序佇列 |

| 觀看洞察與年度回顧 | 個人化推薦發現（`/recommendations`） |
| --- | --- |
| ![觀看洞察](vue_frontend/public/preview/insights.png) | ![個人化推薦](vue_frontend/public/preview/recommendations.png) |
| 有效播放統計、觀看時間趨勢、內容偏好分析與 2026 Wrapped | 種子／演員／類別偏好權重調整、外部結果刷新與回饋黑名單指標 |

| 獨立照片庫（`/photos`） | 批次新增資源（`/add`） |
| --- | --- |
| ![照片庫](vue_frontend/public/preview/photos.png) | ![新增資源](vue_frontend/public/preview/addResource.png) |
| 四欄瀑布流介面，支援全部照片、收藏照片、相簿與最近檢視 | 支援單筆或批次 AVID 匯入（自動去重）、快捷鍵、地區與下載源指定 |

| 下載與即時任務管理 | 系統設定與遠端存取入口 |
| --- | --- |
| ![下載管理](vue_frontend/public/preview/downloads.png) | ![系統設定](vue_frontend/public/preview/settings.png) |
| 即時監控正在下載、等待中與總任務數，透過 WebSocket 同步進度 | 主題與字型預覽、頭像與標題欄位、擴充功能、Cookie、儲存與遠端存取 |

---

## 快速開始

> **說明**：本專案目前位於 `v3.0-dev`，GitHub Releases 尚未發布預編譯安裝包；請依下列三種方式從原始碼建置或啟動。

### 1. Windows 免 Docker 桌面版（Electron）

適合一般本機個人使用，內嵌 Redis、Byparr、Django API、三個 Celery Worker、FFmpeg、N_m3u8DL-RE 與新版側邊欄 UI，不需安裝 Docker Desktop：

```powershell
cd desktop
corepack pnpm install
corepack pnpm run dev
```

首次啟動將透過 6 階段視覺化啟動畫面完成儲存目錄設定、管理員密碼建立（預設帳號 `nassav`）、資料庫遷移與健康檢查。建置 Windows 安裝包與既有資料匯入見 [Windows 桌面版說明](docs/desktop-windows.md)。

### 2. Docker Compose 全棧部署

預設使用 SQLite，包含 Nginx 閘道、API、Redis、Byparr 與三個獨立 Worker。先依 [Compose 部署說明](django_backend/doc/compose-deployment.md) 準備 `.env`、`config.yaml` 與資料目錄，再執行：

```bash
docker compose config --quiet
docker compose up -d --build
docker compose exec api python manage.py createsuperuser --username nassav
```

- 預設僅監聽 `127.0.0.1:9780`；若需遠端公開存取，請配置同源 HTTPS 反向代理與安全 Cookie。
- 定時任務排程器（Beat）以 `--profile scheduler` 啟動，全系統僅執行單一實例；外部 PostgreSQL 與 GPU／Ollama 覆蓋設定見 [Compose 部署說明](django_backend/doc/compose-deployment.md)。

### 3. 本機開發啟動

- **Windows 一鍵啟動**：於倉庫根目錄執行 `.\scripts\dev-local.ps1 -UseWindowsTerminal`（前置工具與參數見 [Windows 本機開發指南](docs/local-dev-windows.md)）。
- **前後端獨立啟動**：後端於 `django_backend/` 使用 `uv`（詳見 [後端說明](django_backend/README.md)），前端於 `vue_frontend/` 使用 `pnpm run dev`（詳見 [前端說明](vue_frontend/README.md)）。
- **安全與並發邊界**：SQLite 為預設單寫入引擎，**不可**讓本機開發、Compose 與 Electron 桌面版同時寫入同一份 `db.sqlite3`。

---

## 本機 AI 字幕系統

NASSAV 內建獨立運作的 Windows 本機 AI 字幕管線（不依賴雲端語音或商業翻譯 API），將語音辨識、智慧斷句與翻譯分層快取，支援中斷恢復與僅重跑翻譯／後製：

```mermaid
flowchart TD
    A["本機影片 (AV / X 影片)"] --> B["Whisper 語音辨識<br/>CUDA / CPU · 視窗快取 · 局部重試 · 斷點恢復"]
    B --> C["對齊與智慧斷句<br/>時間證據匹配 · 日文原稿與分層時間快取"]
    C --> D["本機翻譯管線<br/>預設本機模型 / Ollama hy-mt3 上下文翻譯 · SQLite 階段快取"]
    D --> E["後製與人物詞庫<br/>標點換行 · 版本還原 · 角色著色與排除規則"]
    E --> F["雙語字幕輸出<br/>UTF-8 SRT · Provenance 紀錄 · 字幕管理中心播放"]
```

- **本機執行與彈性控制**：支援 CUDA GPU 加速與資源鎖定、視窗層級時間戳重試、手動匯入 UTF-8 SRT 與多版本還原。
- **品質與邊界說明**：引擎設定、CUDA 驗收紀錄與各階段限制詳見 [本機 AI 字幕引擎](django_backend/doc/subtitles.md) 與 [字幕管理中心 UI](docs/subtitle-center.md)；跨長片完整品質基準仍持續累積中。

---

## 系統架構與技術棧

```mermaid
flowchart LR
    subgraph Clients["存取層（同源 / P2P / 唯讀 MCP）"]
        Desktop["Electron 桌面端<br/>本機 HTTP/WS Gateway"]
        Web["Web / 行動 PWA<br/>Vue 3 新版側邊欄"]
        Remote["遠端行動裝置<br/>WebRTC P2P + Service Worker"]
        MCP["外部 AI 助理<br/>唯讀 MCP Client"]
    end

    subgraph Core["核心服務層（Django + Channels + Celery）"]
        API["Django REST API + Channels WebSocket<br/>單一使用者 Session · CSRF · Origin 校驗"]
        MCPServer["可選 MCP 行程<br/>Bearer Token 唯讀查詢"]
        Workers["Celery 三佇列 Worker + 單一 Beat<br/>default · scrape · download"]
    end

    subgraph Aux["抓取、AI 與儲存層"]
        Byparr["Byparr 3.0.4<br/>瀏覽器頁面抓取"]
        AI["本機 AI 引擎<br/>Whisper · Ollama"]
        DB["SQLite (預設) / PostgreSQL (選配)<br/>Redis · 本機媒體與照片庫"]
    end

    Desktop --> API
    Web --> API
    Remote -->|"P-256 簽章 DataChannel"| API
    MCP --> MCPServer

    API --> Workers
    API --> DB
    MCPServer --> DB
    Workers --> Byparr
    Workers --> AI
    Workers --> DB
```

| 層級 | 技術選型 |
| --- | --- |
| **後端與非同步** | Python `>=3.12` (`uv`) · Django · DRF · Channels (Daphne / Uvicorn) · Celery · Redis · `curl-cffi` · Byparr 3.0.4 |
| **前端與行動端** | Vue 3 · Vite 5 · Pinia · Vue Router · Axios · Tailwind CSS v4 (`pnpm`) · PWA Service Worker |
| **桌面與遠端** | Electron 38 · TypeScript · Node.js `>=22` · WebRTC DataChannel · Cloudflare Workers + Durable Objects |
| **資料與本機 AI** | SQLite WAL（預設）· PostgreSQL `psycopg`（選配）· Whisper · Ollama · FFmpeg · `N_m3u8DL-RE` · MCP Python SDK |

---

## 開發進度與 Roadmap

下表區分「已實作」、「已可用」與「正式環境待驗收」，避免混淆實作狀態與部署驗收：

| 模組／功能 | 狀態 | 備註 |
| --- | --- | --- |
| 核心媒體管理、多源刮削、下載與推薦 | **已實作** | 單一使用者認證與任務 WebSocket 已落地 |
| Windows 免 Docker 桌面版（Electron） | **已可用** | 原始碼與本機打包流程就緒，尚未發布 GitHub Release |
| Docker Compose 全棧部署（SQLite） | **已實作** | 含三佇列 Worker、唯一 Beat 與選配 Ollama／GPU |
| 本機 AI 字幕系統（Windows） | **已可用** | 支援 CUDA、斷點恢復與詞庫；完整品質基準持續驗收 |
| 觀看洞察、首頁資訊流、照片庫、X 影片庫 | **已實作** | 已整合至新版側邊欄宿主 |
| 唯讀 MCP 影片庫介面 | **已實作** | 需選配安裝 `mcp` extra 與設定獨立 Bearer Token |
| WebRTC P2P 遠端存取 | **正式環境待驗收** | 本機驗證完成；跨網 NAT、TURN 與實機長播待部署驗收 |
| PostgreSQL 正式切換 | **開發中** | 開發庫已匯入；業務回歸與正式停寫切換尚未完成 |
| Byparr 正式環境驗收 | **本機已切換** | P4/P5 壓力樣本與回滾演練尚未完成 |

完整開發規劃見 [ROADMAP.md](ROADMAP.md)，詳細版本歷史見 [CHANGELOG.md](CHANGELOG.md)。

---

## 技術文件

完整 50+ 份技術文件分類總表請參閱 **[技術文件總索引（docs/index.md）](docs/index.md)**：

| 角色 | 優先閱讀入口 |
| --- | --- |
| **一般使用者** | [Windows 桌面版](docs/desktop-windows.md) · [遠端存取使用指南](docs/remote-access-user-guide.md) · [本機 AI 字幕](django_backend/doc/subtitles.md) · [字幕管理中心](docs/subtitle-center.md) · [觀看洞察](django_backend/doc/video-insights.md) · [照片庫](docs/photo-library.md) · [擴充功能下載](docs/media-harvest-download.md) |
| **部署與維運者** | [Compose 部署](django_backend/doc/compose-deployment.md) · [Windows 本機開發](docs/local-dev-windows.md) · [設定契約](django_backend/doc/configuration-contract.md) · [代理路由](django_backend/doc/proxy-routing.md) · [資料庫與備份](django_backend/doc/database.md) · [PWA 部署](docs/pwa.md) · [專案品質與邊界](docs/project-quality.md) |
| **開發者與 AI 協作** | [後端說明](django_backend/README.md) · [前端說明](vue_frontend/README.md) · [遠端存取部署](remote-access/README.md) · [API 介面](django_backend/doc/interface.md) · [MCP 串接](django_backend/doc/mcp-connector.md) · [開發規範（AGENTS.md）](AGENTS.md) · [AI 開發索引](docs/ai/README.md) |

---

## 授權條款與致謝

### 授權與使用邊界

- 本專案主體採用 **MIT License** 開源，詳見 [LICENSE](LICENSE)。
- `TwitterMediaHarvest/` 子目錄保留原有 **Mozilla Public License 2.0 (MPL-2.0)** 授權條款，詳見 [TwitterMediaHarvest/LICENSE](TwitterMediaHarvest/LICENSE)。
- 本專案設計為**單一使用者本機／私有環境自託管**之個人媒體管理工具；請僅用於整理您合法取得與擁有存取權限之個人媒體，並自行遵守所在地法律與服務條款。

### 上游開源致謝

本專案由 [HACHI_tw](https://github.com/huangian960209-design/NASSAV) 獨立維護，早期架構與基礎程式碼源自以下優秀開源專案，特此致謝：

- [Satoing/NASSAV](https://github.com/Satoing/NASSAV) — NASSAV 原始開源專案（MIT License）
- [Florenz0707/NASSAV](https://github.com/Florenz0707/NASSAV) — Django / Celery / Vue 重構架構基礎
- [EltonChou/TwitterMediaHarvest](https://github.com/EltonChou/TwitterMediaHarvest) — X（Twitter）媒體下載瀏覽器擴充功能上游專案（Elton H.Y. Chou，MPL-2.0）

# Changelog

本文件記錄 **Nyxia**（原 **NASSAV**）的主要版本演進與功能變更。目前主線位於 `v3.0-dev`，GitHub Releases 尚未建立正式二進位發行版。

---

## v3.0-dev（主線開發中）

### 品牌重塑與安全遷移（Nyxia Rebranding Migration）

- **全系統品牌統一為 Nyxia**：建立前端（`vue_frontend/src/config/brand.js`）、桌面端（`desktop/src/main/brand.ts`）與後端（`django_backend/django_project/brand.py`）中央品牌設定，更新前端網頁標題、PWA Manifest、登入頁、設定頁、Electron 啟動畫面、系統匣與安裝程式名稱（`Nyxia-Setup-${version}.exe`），以及保留版側邊欄宿主 AST 文案適配器（`desktop/scripts/brand-text-adapter.mjs`）。
- **環境變數與 CLI 向下相容**：後端、Vite、Compose 與桌面端腳本全面支援 `NYXIA_*` 優先並保留 `NASSAV_*` fallback；`pyproject.toml` 新增 `nyxia-*` 執行指令同時保留 `nassav-*` 別名。
- **資料與升級相容保護**：維持原有資料庫結構（`nassav_*` 資料表）、API/WebSocket 路由（`/nassav/api/*`、`/nassav/ws/tasks/`）、瀏覽器儲存鍵值、預設管理員帳號（`nassav`）、Electron `appId`（`io.nassav.desktop`）、`%APPDATA%\NASSAV` `userData` 與 `%LOCALAPPDATA%\NASSAV` 資料目錄。

### 桌面端與部署體驗（Windows 免 Docker）

- **Electron Windows 桌面版（`desktop/`）**：推出獨立封裝方案（`Nyxia-Setup-0.2.0.exe` / 原 `NASSAV-Setup-0.2.0.exe` 建置流程），內嵌 Redis、Byparr、Django API、三個 Celery Worker、FFmpeg、N_m3u8DL-RE 與新版側邊欄 Vue UI，免安裝 Docker Desktop 即可本機執行。
- **啟動管理與故障復原**：提供 6 階段視覺化啟動畫面、首次初始化精靈（選擇儲存目錄與設定管理員密碼）、受管理服務監督、區域網路存取開關與一鍵檢視日誌／重試復原機制。
- **新版側邊欄宿主與增量整合**：統一 `pnpm run dev/build/preview` 至新版側邊欄入口，並提供獨立增量安裝腳本（`install-insights-addon.mjs`、`install-insights-backend.mjs`）。

### 本機 AI 字幕系統（Windows 本機引擎）

- **Whisper 語音辨識（ASR）**：支援 CUDA GPU 加速與資源鎖定、零長度片段與受限尾界相容、局部時間戳重試、視窗快取、兩層 PCM 切片重辨識與增量中斷恢復（Checkpoints）。
- **對齊與智慧斷句**：建立分層時間快取、逐段時間證據匹配、標點換行排版、後製工具與版本還原，支援只重跑翻譯而不重跑辨識。
- **本機翻譯管線**：支援 `local` 預設模型與本機 Ollama `hy-mt3`（`nassav-hymt3:1.8b-q4`）上下文日譯繁中，具備 SQLite 分階段快取（`draft` / `refine` / `final`）、品質驗證與失敗回退。
- **字幕管理中心與人物詞庫**：支援 UTF-8 SRT 匯入／切換、單項滑動選擇器，以及人物詞庫單一編輯面板、搜尋與三段確認篩選、色票預覽、角色合併、每影片獨立候選排除（含原子寫入與版本鎖）與已載入字幕出現紀錄跳轉。

### 觀看洞察與播放體驗

- **觀看洞察（`/insights`）**：新增播放事件追蹤、觀看會話、片段熱度統計、每日統計、定期／年度回顧（Wrapped）與成就系統（全本機規則計算，無需外部 AI 或 API Key）。
- **多元劇院與播放工具**：新增劇院模式、四格同步劇院、已下載短片流（Reel，含音高調整 Worklet）、播放牆與篩選輪盤、本機收藏播放佇列、卡片懸停預覽、時間軸標記列與跨裝置觀看進度同步。
- **串流與媒體處理**：強化 HTTP Range 串流、預讀（Lookahead）、影片 Faststart 處理與播放器離開時的錯誤提示清理。

### 媒體庫深化與擴充模組

- **首頁資訊流**：新版首頁改為三欄式寬版影片資訊流（為我推薦、最近加入、我的精選、繼續觀看），結合右側影音庫資訊與任務中心。
- **X（Twitter）影片庫與瀏覽器擴充功能**：新增本機 X 影片掃描、側車 HTML 解析、創作者／標籤聚合與自適應橫直式詳情頁（`/x/:videoId`）；倉庫整合 `TwitterMediaHarvest/` 原始碼（MPL-2.0）與打包腳本。
- **照片庫（`/photos`）**：新增獨立於影片庫的四欄瀑布流照片索引，支援全部照片、收藏照片、相簿與最近檢視。
- **片庫元資料強化**：新增自訂收藏清單與精華片段（支援起訖秒數，涵蓋 AV 與 X 影片）、發行商／系列／自訂地區管理、1–4 星評價與時間戳備註、演員詳細檔案（中英文名、生日、身高三圍、罩杯、頭像裁切上傳）、進階搜尋、相關作品推薦、隨機挑選、多儲存位置管理與硬連結去重容量統計（`scripts/disk_usage.py`）。

### 遠端存取、行動端與 AI 生態

- **WebRTC P2P 遠端存取（`remote-access/`）**：免公網暴露本機後端，提供 loopback Agent、Cloudflare Worker + Durable Object 信令、P-256 簽章與公鑰釘選、一次性邀請配對與獨立 Cookie Jar、Service Worker 2 MiB Range 媒體代理，以及系統設定內的六分頁／八步精靈。
- **行動端與 PWA**：新增手機／平板響應式排版、觸控回饋與 PWA 離線外殼安裝。
- **唯讀 MCP 介面**：新增可選 Streamable HTTP MCP 伺服器（`django_project/mcp_server.py`），採專用 Bearer Token 認證供 AI 助理唯讀查詢本地片庫與觀看紀錄。

### 專案治理與獨立開源化

- 建立獨立 GitHub 倉庫（`huangian960209-design/NASSAV`），補齊根目錄 MIT `LICENSE`、中英文產品展示 README、完整文件導覽與跨 AI Agent 開發索引（`docs/ai/`）。

---

## v2.4.0（2026-09-28）

- **單一使用者存取邊界**：業務 API 與任務 WebSocket 導入登入 Session、寫入請求 CSRF 校驗與 WebSocket Origin 校驗，前端處理會話過期與斷線輪詢補償。
- **部署與模組治理**：明確 SQLite 與外部 PostgreSQL 的 Compose 模式、三佇列 Worker 與唯一 Beat，無效設定於啟動時明確失敗；移除 `origin_project/` 歷史參考目錄與未使用輔助腳本。
- **主題與對比度**：統一設計系統變數並調整深淺色主題文字對比。

## v2.3.0（2026-09-28）

- **非同步資源刮削**：新增資源刮削任務與狀態查詢介面，新增／刷新資源可透過 WebSocket 追蹤階段進度。
- **全棧 Compose 與 PostgreSQL 選配**：新增前后端、Redis、Byparr 與三獨立 Worker 的完整 Compose 編排，支援 GPU／Ollama Profile、獨立抓取／下載代理路由與 PostgreSQL 備份還原命令。
- **修復**：修復 Celery 佇列查詢阻塞 WebSocket 握手問題，擴大 `translated_title` 長度上限。

## v2.2.0（2026-09-26）

- **Byparr 頁面抓取遷移**：導入固定 digest 的 Byparr 3.0.4 與統一瀏覽器抓取層，MissAV 預設瀏覽器優先、Jable 預設直連優先；共用業務頁面校驗並維持原有 Cookie API 與資料表結構。

## v2.1.0（2026-04-17）

- **外部搜尋與快取**：新增演員／分類詳情頁的外部搜尋聚合介面（首期 Jable）、頁面級快取與強制刷新入口，並新增 OpenAPI Schema 與互動文件頁。
- **路徑規範**：核心介面統一無尾斜杠主路徑並保留相容路由。

## v2.0.0（2026-03-29）

- **推薦系統主鏈路**：新增 `RecommenderManager`、推薦策略分層、推薦 API、封面代理快取與獨立推薦頁面，支援過濾本地已有資源與手動觸發推薦。

## v1.4.0（2026-02-25）

- **行動端適配與無障礙（Accessibility）**：新增抽屜式導覽、自動換行批次控件、ARIA 語義與鍵盤 Esc 關閉；統一全站設計系統色彩變數並以 SVG 取代 Unicode 功能圖示。

## v1.3.0 – v1.3.8（2026-01 – 2026-02）

- 新增系統設定頁、Cookie 管理、使用者設定持久化、JavBus 女優頭像、觀看／收藏狀態與篩選、後端模糊標題搜尋、字型選擇、批次新增錯誤碼展示、SQLite WAL 模式與定時備份任務。

## v1.0.0 – v1.2.0（早期基礎版本）

- 建立多來源資源取得、JavBus 元資料刮削、SQLite ORM 遷移、Celery 非同步下載、細粒度刷新控制、Ollama 日譯中標題翻譯與清洗、演員／分類聚合與 WebSocket 即時下載進度。

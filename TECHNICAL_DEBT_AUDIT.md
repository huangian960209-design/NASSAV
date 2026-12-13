# NASSAV — Technical Debt Audit Report（Phase 0 技術債稽核報告）

> **稽核性質**：Phase 0 唯讀技術債稽核（未修改任何既有原始碼、設定、依賴或資料庫；未執行耗時建置、AI 推論或測試）。
> **稽核日期**：2026-12-12
> **稽核基準**：`main` 分支工作樹（包含 `dcd4329e` 與 `919bc517` 之後的當前狀態）

---

## 1. Executive Summary

NASSAV 已從早期單體刮削／下載工具演進為涵蓋 **Django + DRF + Channels + Celery 後端**、**本機 CUDA `whisper.cpp` + Ollama AI 字幕子系統**、**Vue 3 + Vite + Pinia 單一來源前端**、**Electron Windows 桌面殼層**、**Cloudflare Worker + WebRTC P2P 遠端存取** 以及 **Chrome 媒體擷取擴充功能** 的多子系統私人影音管理平台。

歷次 AI 輔助迭代大幅擴充了功能深度，但也累積了跨層安全性缺口、殘留雙入口工具鏈、同步阻塞與資料庫索引缺失、AI 字幕 VRAM 競爭／效能放大器，以及文件與 CI 漂移。本次稽核以實際程式碼與靜態盤點為依據，共識別：

- **Confirmed（已確認問題）**：**19 項**（`P0`: **4**、`P1`: **8**、`P2`: **6**、`P3`: **1**）
- **Suspected（尚待驗證疑慮）**：**4 項**（`P1`: **2**、`P2`: **2**）
- **Improvement（可選改善機會）**：**3 項**（`P3`: **3**）

### 核心高風險摘要

1. **高嚴重度安全與資料破壞風險（P0/P1）**：`AVResource` 多個 API 端點將未消毒的 `avid`／`actor_name` 直接拼接進 `Path(...)` 並執行 `unlink`／`shutil.rmtree`（`TD-001`）；桌面端 `LocalGateway` 在開啟區域網路存取（`0.0.0.0`）時暴露無認證的 `/nassav/desktop/import/saved-playback-queues.json` 讀寫刪與無上限請求體（`TD-002`）；`SECRET_KEY` 在 `DEBUG=False` 時仍靜默退回硬編碼預設值且登入端點無暴力破解限流（`TD-005`）；9/10 個 Electron IPC handler 缺乏 `event.sender` 與型別檢查（`TD-012`）。
2. **確定性功能與建置失效（P0）**：`batch_translate_titles_task` 查詢不存在的 `AVResource.title` 欄位並吞噬 `FieldError`（`TD-003`）；`vue_frontend/Dockerfile` 漏複製 `pwa/`、`insights-addon/`、`home-feed/`、`photo-library/` 導致 Docker 前端建置失敗（`TD-004`）。
3. **AI 字幕 VRAM 競爭與效能放大（P1）**：`entities.py` 與標題 `OllamaTranslator` 繞過 `gpu_lease` 及 `ScopedOllamaRuntime`，將模型留駐於共享 Ollama，進而觸發 `ASRBackend` 輪詢 120 秒後靜默退回 CPU（約慢 7–20 倍，`TD-006`）；加上 `repair_japanese` 最多 12 次 FFmpeg + 1.08 GB 模型重載、`runner.py` 重複呼叫 `engine.generate_subtitles`、每次啟動重算 CUDA DLL 雜湊等，造成整體字幕耗時與磁碟 I/O 放大（`TD-007`）。
4. **前端資源洩漏與雙入口殘留（P1/P2）**：Vue 3 `onUnmounted` 於模板 ref 歸零後才清理 `hls.js`／`<video>`，加上 `ConfirmDialog.vue` 監聽器未清理與劇院元件殘留連線（`TD-010`）；前端雖已收斂為單一來源 Vite 建置，工作樹仍殘留 `current-frontend.mjs`、`vite.insights.config.js`、8 支 AST `*-adapter.mjs` 與 10 支一次性熱修腳本（`TD-015`）。

---

## 2. 系統架構地圖

### 2.1 整體系統架構

```mermaid
flowchart TD
    User["使用者瀏覽器 / PWA / 平板"] -->|"同源 HTTP / WS"| Gateway["Electron LocalGateway :port / Nginx"]
    RemoteClient["遠端瀏覽器 (WebRTC DataChannel)"] -->|"WSS 信令"| CFWorker["Cloudflare Worker + Durable Object (SignalRoom)"]
    CFWorker <-->|"WebRTC P2P + 信令"| RemoteAgent["remote-access/agent (127.0.0.1:9785)"]
    RemoteAgent -->|"Loopback HTTP Proxy"| DjangoAPI["Django + DRF + Channels (Uvicorn ASGI)"]
    Gateway -->|"/nassav/api/* & /nassav/ws/*"| DjangoAPI
    DjangoAPI -->|"ORM"| DB["SQLite (WAL) / PostgreSQL (可選)"]
    DjangoAPI -->|"非同步任務佇列"| Redis["Redis"]
    Redis -->|"default / scrape / download (solo)"| Celery["Celery Workers"]
    Celery -->|"頁面抓取"| Byparr["Byparr / 來源網站"]
    Celery -->|"獨立子程序"| SubtitleRunner[".subtitle-venv runner.py"]
    SubtitleRunner -->|"CUDA 12.4 / CPU"| WhisperCLI["whisper-cli.exe v1.9.1"]
    SubtitleRunner -->|"ScopedOllamaRuntime / Shared"| Ollama["Ollama (127.0.0.1:11434)"]
    MCPClient["MCP Client"] -->|"Bearer Token"| MCPServer["django_project/mcp_server.py"]
```

### 2.2 前後端與子系統技術堆疊

| 子系統 | 主要技術與版本依據 | 設定來源 |
| --- | --- | --- |
| 後端 API / 非同步 | Python >=3.12、Django >=5.1、DRF >=3.15、Channels >=4.3.2、Uvicorn >=0.40.0、Celery >=5.4、Redis >=5.0、curl-cffi >=0.14.0、Pillow >=11.0、psycopg[binary] >=3.2.3、mcp >=2,<3（可選） | `django_backend/pyproject.toml` (`v1.3.5`) |
| AI 字幕引擎 | 隔離 `.subtitle-venv`（無 Django）、外部 `whisper-cli.exe` v1.9.1（CUDA 12.4 / CPU）、`uav_downloader`、Ollama（`nassav-hymt3:1.8b-q4` / `7b-q4`）、SQLite `context-translations.sqlite3` | `django_backend/nassav/subtitles/` |
| 前端 SPA / PWA | Vue ^3.4.21、Vite ^5.2.0、Pinia ^2.1.7、Vue Router ^4.3.0、Axios ^1.6.8、hls.js ^1.7.5、Tailwind CSS ^4.1.18、qrcode 1.5.4 | `vue_frontend/package.json` (`v1.3.5`) |
| Windows 桌面殼層 | Electron ^38.2.1、electron-builder ^26.0.12、http-proxy ^1.18.1、TypeScript ^5.9.3、tsx ^4.20.6 | `desktop/package.json` (`v0.2.0`) |
| 遠端存取與信令 | Node >=22、`ws` 8.18.3、Cloudflare Worker + Durable Object、WebRTC DataChannel + ECDSA P-256 | `remote-access/package.json`（無 version） |
| Chrome 擴充功能 | `TwitterMediaHarvest/`（Webpack 5、TypeScript、MPL-2.0） | `TwitterMediaHarvest/package.json` |

### 2.3 核心模組及其職責

- **Django 核心（`django_backend/nassav/`）**：`views.py` / `urls.py` / `serializers.py` 提供 REST API；`models.py`、`analytics_models.py`、`photo_models.py`、`subtitle_models.py` 管理資料模型；`tasks.py`、`scrape_jobs.py`、`consumers.py` 處理任務佇列、去重與 WebSocket 推播；`source/` 與 `page_fetching/` 負責外站刮削；`services.py` 與 `m3u8downloader/` 負責影片下載；`recommendation/` 提供個人化推薦與封面快取；`xvideo/` 提供本機 X 影片掃描與串流；`mcp_service.py` 提供唯讀 MCP 查詢。
- **AI 字幕（`django_backend/nassav/subtitles/`）**：`service.py` 管理 `SubtitleJob` 單飛鎖與崩潰回滾；`engine.py` 封裝子程序執行與取消；`runner.py` 掛載 `uav_downloader` monkey-patch 並串接 ASR、修復、切分、翻譯與呈現；`asr_backend.py` 管理 `gpu_lease`、VRAM 檢查與 `whisper-cli.exe`；`model_runtime.py` 管理私有 `ScopedOllamaRuntime`；`translation.py` 實作 Hy-MT3 串流翻譯與階段快取；`recognition_recovery.py` 與 `checkpoints.py` 管理視窗級斷點續傳與分割重試；`alignment.py` / `timing_evidence.py` / `pipeline.py` / `postprocess.py` 管理時間軸證據與後處理；`entities.py` 管理角色詞庫。
- **前端（`vue_frontend/src/`）**：`main.js`、`App.vue`、`router/index.js`（31 條路由）、`api/index.js`、`stores/`（16 個 Pinia store）、`components/theater/`（劇院模式與多宮格播放）、`transport/`（HTTP/SW/WebRTC 傳輸抽象）。
- **桌面端（`desktop/src/main/`）**：`main.ts` 管理視窗、IPC 與單實例；`native-stack-manager.ts` 管理內嵌 Python/Redis/Byparr/Celery 程序；`local-gateway.ts` 提供靜態前端與 `/nassav/api/`、`/nassav/ws/` 反向代理；`remote-integration.ts` 橋接安全儲存與遠端主機生命週期。
- **遠端存取（`remote-access/`）**：`cloud/worker.js` 提供房間、配對授權、ICE 憑證與 WebSocket 信令轉發；`agent/` 提供本機控制伺服器、ECDSA P-256 挑戰驗證與 API/WS 橋接；`desktop/` 提供桌面版設定與安全加密封裝。

### 2.4 主要資料流向與功能入口

1. **標準瀏覽器／桌面請求流**：`vue_frontend/src/views/` → `stores/` / `api/index.js` →（桌面經 `LocalGateway`）→ `django_project/urls.py` → `nassav/urls.py` → DRF Views → `models.py` / Services。
2. **刮削與下載非同步流**：API → `scrape_jobs.py` / `tasks.py` → Redis（`default` / `scrape` / `download` 佇列）→ Celery solo worker → `resource_service.py` / `VideoDownloadService` → Channels `consumers.py` → 前端 `websocket.js`。
3. **AI 字幕子程序流**：`subtitle_views.py` → `subtitle_tasks.py` → `subtitles/service.py` → `engine.py`（啟動 `.subtitle-venv` `runner.py`）→ `whisper-cli.exe` / `Ollama` → `SUBTITLE_DIR` + `legacy` sidecar + `SubtitleJob`。
4. **遠端 P2P 流**：瀏覽器 `remote-connection.js` ↔ `cloud/worker.js`（信令）↔ `remote-host.js` / `agent/server.mjs` ↔ `agent/api-bridge.mjs` → 本機 Django API。

### 2.5 高風險及高複雜度區域（依檔案行數與複雜度）

| 檔案路徑 | 行數 | 高風險原因 |
| --- | --- | --- |
| `django_backend/nassav/views.py` | 2,734 | 混合 HTTP 解析、檔案 I/O、縮圖、批次協調與 ORM 查詢；含多處路徑穿越與同步阻塞 |
| `vue_frontend/src/components/theater/DownloadedReelTheater.vue` | 2,745 | 複雜播放池、手勢與卸載生命週期管理 |
| `vue_frontend/src/views/RecommendationsView.vue` | 2,014 | 推薦瀑布流、篩選與狀態同步 |
| `vue_frontend/src/components/theater/SimpleTheaterMode.vue` | 1,978 | 雙槽切換與 `onUnmounted` ref 歸零清理漏洞 |
| `django_backend/nassav/tasks.py` | 1,276 | Redis 鎖、Celery inspector 輪詢、下載與失效的 `batch_translate_titles_task` |
| `django_backend/nassav/source/Jable.py` | 813 | 外站 HTML 解析與多重異常吞噬 |
| `django_backend/nassav/models.py` | 790 | 核心 ORM 模型、缺少高頻索引與冗餘 `metadata` JSON |
| `django_backend/nassav/subtitles/asr_backend.py` | 562 | `gpu_lease`、VRAM 輪詢、CPU 降級與模型雜湊校驗 |
| `django_backend/nassav/subtitles/recognition_recovery.py` | 550 | 視窗級斷點恢復、心跳掃描與 PCM 遞迴分割 |
| `django_backend/nassav/subtitles/runner.py` | 446 | 對 `uav_downloader` 進行約 14 處 monkey-patch 與重複編排 |
| `remote-access/cloud/worker.js` | 287 | Durable Object 信令轉發、連線上限與未限流認證 |
| `desktop/src/main/local-gateway.ts` | 219 | 未認證本機匯入端點與 LAN 暴露面 |

---

## 3. 技術債整體評估

| 稽核維度 | 風險評級 | 核心現象摘要 |
| --- | --- | --- |
| A. 程式碼品質 | **高** | `views.py`/`tasks.py`/劇院元件嚴重膨脹；刪除邏輯三處分歧；174 處 `except Exception` 含靜默吞噬；`batch_translate_titles_task` 欄位名稱錯誤直接失效 |
| B. 系統架構 | **高** | `runner.py` 深度 monkey-patch 外部套件；前端已收斂單一來源但仍殘留全套雙入口與 AST 修補腳本；後端端點無視參數（`refresh_m3u8`） |
| C. 效能與資源管理 | **高** | `StorageStatsView` 同步全目錄 `rglob`、序列化逐筆 `stat()`、N+1 查詢、`time.sleep(2)` 阻塞；AI 字幕共享 Ollama VRAM 競爭導致退回 CPU；前端 `hls.js`／計時器洩漏 |
| D. 安全性 | **極高** | `AVResource` 多端點路徑穿越可刪任意檔案／目錄；`LocalGateway` 未認證匯入端點；`SECRET_KEY` 預設值外洩風險；Electron IPC 欠缺 sender 驗證；Signaling 連線槽位可被未驗證耗盡 |
| E. 資料庫 | **中高** | 高頻排序/過濾欄位欠缺索引；`AVResource` 欄位與 `metadata` JSON 重複儲存；`select_for_update()` 在 SQLite 為空操作 |
| F. 前端 | **中高** | 模板 ref 於 `onUnmounted` 歸零導致播放器無法釋放；Tailwind Token 錯配與硬編碼色碼；響應式斷點在平板模式衝突；`EmptyState.vue` `v-html` 隱患 |
| G. AI 字幕子系統 | **高** | Phase 5 本身僅增加 SQLite 階段快取，但 `entities.py`/`OllamaTranslator` 繞過租約造成的 VRAM 搶佔、`repair_japanese` 12 次重載、`runner.py` 重複入口與過重心跳磁碟 I/O 構成實質退化風險 |
| H. 測試與依賴 | **中高** | 後端 GitHub CI 損壞；未 mock 的 Ollama 測試導致預設 `pytest` 失敗；前端缺 `typecheck` 與寬鬆 ESLint；`vue_frontend/Dockerfile` 建置失敗；`TwitterMediaHarvest` MPL-2.0 上游標註不足 |

---

## 4. 已確認問題清單（Confirmed）

### `TD-001` — 多處 `AVResource` 端點未驗證 `avid`／`actor_name` 導致路徑穿越與任意檔案／目錄刪除

- **所屬模組**：Django Backend（API Views / Resource Service）
- **檔案路徑與行號**：`django_backend/nassav/views.py:728,1231,1244,1303,1425,1435,1739-1749,1874,1903-1946,2032,2154,2170,2218-2263`；`django_backend/nassav/resource_service.py:458,582,645,693-695`
- **狀態**：Confirmed ｜ **嚴重程度**：`P0` ｜ **證據可信度**：高 ｜ **預估修復成本**：低 ｜ **回歸風險**：低
- **實際證據**：`ResourcesBatchView.post`（`views.py:2032`）直接取 `avid = (act.get("avid") or "").upper()`（允許 `/` 與 `..`），於 `delete-video`（`2154,2170`）拼接 `Path(settings.VIDEO_DIR) / f"{avid}.mp4"` 並呼叫 `unlink_video_file`，於 `delete`/`delete-all`（`2218-2263`）執行 `backup_dir = backup_root / avid; shutil.rmtree(backup_dir)`。`DeleteResourceView.delete`（`1874,1903-1946`）與 `DownloadView.delete`（`1739-1749`）允許 `avid = ".."`（刪除 `backup_root` 上層目錄）及 Windows `\`；`ResourceCoverView.get`（`1231,1244,1303`）與 `DownloadAbspathView.get`（`1425,1435`）允許讀取／探測目錄外檔案；`resource_service.py:645` 直接用抓取的 `actor_name` 寫入 `AVATAR_DIR / f"{actor_name}.jpg"`。
- **問題形成原因**：`xvideo`、`photo_library`、`subtitles`、`download_stream` 均有路徑邊界驗證，唯獨早期 `AVResource` 端點直接信任路徑參數或 JSON `avid`。
- **目前與未來影響**：已登入操作者或遭 XSS／CSRF 利用時，可刪除伺服器任意目錄／`.mp4` 或讀取目錄外圖片；刮削資料若含 `../` 可於伺服器寫入目錄外頭像檔案。
- **建議修復方式**：抽離共用 `validate_avid()` 與 `resolve_within_root(root, rel)` 輔助函式，對所有 `AVResource` 端點與 `ResourceService`、`ActorAvatarView` 強制執行白名單字元與 `Path.resolve().is_relative_to(root)` 檢查。
- **驗證方法**：撰寫針對 `avid="../x"`、`avid=".."`、`avid="a/b"` 與含 `../` 之 `actor_name` 的單元／API 測試，確認回傳 `400` 且目標檔案不受影響。

### `TD-002` — `LocalGateway` 未驗證本機匯入端點、無上限請求體與未捕獲 `URIError`

- **所屬模組**：Electron Desktop（`local-gateway.ts`）
- **檔案路徑與行號**：`desktop/src/main/local-gateway.ts:61-63,99-102,108,134-211`；`desktop/src/main/native-stack-manager.ts:186`
- **狀態**：Confirmed ｜ **嚴重程度**：`P0` ｜ **證據可信度**：高 ｜ **預估修復成本**：低 ｜ **回歸風險**：低
- **實際證據**：`local-gateway.ts:99-102,134-201` 暴露 `/nassav/desktop/import/saved-playback-queues.json`（`GET`、`PUT`、`DELETE`），未做任何身分驗證；當桌面設定啟用區域網路存取（`native-stack-manager.ts:186` 將 `LocalGateway` 綁定至 `0.0.0.0`）時，同網段任何裝置均可讀取、覆寫或歸檔刪除該 JSON 檔。此外 `readRequestBody`（`204-211`）無大小上限（可耗盡記憶體），且第 `108` 行 `decodeURIComponent(pathname)` 無 `try/catch`，傳入 `/%E0%A4%A` 會拋出未處理 `URIError` 導致連線掛起。
- **問題形成原因**：桌面版為遷移舊版收藏佇列設計了本機匯入端點，未區分 loopback 與 LAN 綁定介面，亦未加請求上限與解碼保護。
- **目前與未來影響**：開啟 LAN 存取時造成區域網路任意讀寫／清空收藏佇列檔與記憶體 DoS；畸形 URL 可使請求永遠不回傳。
- **建議修復方式**：僅允許 `127.0.0.1`/`::1` 來源呼叫 `handleSavedQueuesImport`（或要求桌面 session/token）、為 `readRequestBody` 加上明確上限（例如 5 MB）並回傳 `413`，以及為 `decodeURIComponent` 加上 `try/catch` 回傳 `400`。
- **驗證方法**：在 `desktop/tests/` 新增 `local-gateway` 測試，驗證非 loopback 請求被拒絕、超大 `PUT` 回傳 `413`、畸形 `%` 編碼路徑回傳 `400`。

### `TD-003` — `batch_translate_titles_task` 查詢不存在的 `AVResource.title` 欄位並吞噬錯誤

- **所屬模組**：Django Backend（Celery Tasks）
- **檔案路徑與行號**：`django_backend/nassav/tasks.py:873-875,941`；`django_backend/nassav/models.py:275-292`
- **狀態**：Confirmed ｜ **嚴重程度**：`P0` ｜ **證據可信度**：高 ｜ **預估修復成本**：低 ｜ **回歸風險**：低
- **實際證據**：`tasks.py:873-875` 執行 `query &= (Q(title__isnull=False) & ~Q(title="")) | (Q(source_title__isnull=False) & ~Q(source_title=""))`，但 `AVResource`（`models.py:275-292`）僅定義 `original_title` 與 `source_title`，並無 `title` 欄位。執行時必然拋出 `django.core.exceptions.FieldError`，隨即被第 `941` 行 `except Exception as e` 捕獲。
- **問題形成原因**：`AVResource` 模型重構拆分為 `original_title`／`source_title` 後，`batch_translate_titles_task` 未同步更新且缺乏測試覆蓋。
- **目前與未來影響**：所有批次標題翻譯背景任務 100% 失敗，無法完成批次翻譯。
- **建議修復方式**：將 `Q(title...)` 修正為 `Q(original_title...)`，並檢查函式內部是否仍有 `.title` 屬性存取。
- **驗證方法**：為 `batch_translate_titles_task` 補上使用 mock translator 的單元測試並執行 `pytest`。

### `TD-004` — `vue_frontend/Dockerfile` 漏複製目錄導致 Docker 前端建置失敗

- **所屬模組**：Build / Docker（Frontend）
- **檔案路徑與行號**：`vue_frontend/Dockerfile:6-9`；`vue_frontend/vite.config.js:4,33`；`vue_frontend/src/views/HomeFeedView.vue:24`；`vue_frontend/src/views/PhotoLibraryView.vue:7`
- **狀態**：Confirmed ｜ **嚴重程度**：`P0` ｜ **證據可信度**：高 ｜ **預估修復成本**：低 ｜ **回歸風險**：低
- **實際證據**：`vue_frontend/Dockerfile:6-9` 僅 `COPY` 了 `index.html`、`postcss.config.js`、`tailwind.config.js`、`vite.config.js`、`public/` 與 `src/` 後即執行 `pnpm run build`。但 `vite.config.js:4,33` 導入 `./pwa/plugin.js` 與 `./insights-addon/remote.html`，且 `HomeFeedView.vue:24` 導入 `../../home-feed/index.js`、`PhotoLibraryView.vue:7` 導入 `../../photo-library/index.js`。
- **問題形成原因**：單一來源前端整合了 `pwa/`、`insights-addon/`、`home-feed/`、`photo-library/`，但 `Dockerfile` 未同步更新 `COPY` 清單。
- **目前與未來影響**：`docker compose build frontend` 無法成功建置映像檔。
- **建議修復方式**：在 `vue_frontend/Dockerfile` 補齊 `COPY pwa ./pwa`、`COPY insights-addon ./insights-addon`、`COPY home-feed ./home-feed`、`COPY photo-library ./photo-library`（或收斂 `home-feed`/`photo-library` 進入 `src/` 後再精簡）。
- **驗證方法**：於修復階段執行 `docker compose build frontend` 驗證建置成功且路由正常。

### `TD-005` — `SECRET_KEY` 於正式模式仍靜默退回硬編碼預設值，且登入端點缺少暴力破解限流

- **所屬模組**：Django Backend（Settings & Auth）
- **檔案路徑與行號**：`django_backend/django_project/settings.py:44-46,50,64-71,78`；`django_backend/nassav/auth_views.py:36-64`；`django_backend/nassav/scrape_jobs.py:109-121`
- **狀態**：Confirmed ｜ **嚴重程度**：`P1` ｜ **證據可信度**：高 ｜ **預估修復成本**：低 ｜ **回歸風險**：中（需確保本機／桌面啟動流程有自動注入或產生隨機 `SECRET_KEY`）
- **實際證據**：`settings.py:44-46` 在未設定環境變數 `SECRET_KEY` 時，即使 `DEBUG=False`（第 50 行）仍靜默使用 `"django-insecure-nassav-backend-secret-key-change-in-production"`，該金鑰同時簽署 Django Session Cookie 與 `X-Resource-Job-Token`（`scrape_jobs.py:109-121`）。`SESSION_COOKIE_SECURE` 與 `CSRF_COOKIE_SECURE` 預設 `False`；`login_view`（`auth_views.py:36-64`）無任何速率限制或失敗鎖定。
- **問題形成原因**：為方便本機直接啟動而保留硬編碼 fallback，未區分 `DEBUG=False` 的強制檢查；單一操作員登入視圖未接入限流器。
- **目前與未來影響**：任何未設定環境變數的非 Compose 部署都使用公開的 `SECRET_KEY`（Session 與任務 Token 可被偽造）；若暴露於公網，攻擊者可無限嘗試操作員密碼。
- **建議修復方式**：在 `DEBUG=False` 且未設定 `SECRET_KEY`（或為 `django-insecure-` 開頭）時於本機產生並持久化隨機金鑰至 `.env`/設定檔或直接拒絕啟動；為 `login_view` 加入基於 IP／帳號的滑動視窗限流（例如 Redis 計數器）。
- **驗證方法**：檢查無 `SECRET_KEY` 且 `DEBUG=False` 時不再使用硬編碼值；測試連續錯誤登入於門檻後回傳 `429`。

### `TD-006` — AI 字幕 `entities.py` 與標題 `OllamaTranslator` 繞過 `gpu_lease` 與 `ScopedOllamaRuntime`，引發 VRAM 搶佔與靜默降級 CPU

- **所屬模組**：AI Subtitle Subsystem & Translator
- **檔案路徑與行號**：`django_backend/nassav/subtitles/runner.py:272-281`；`django_backend/nassav/subtitles/entities.py:283-299`；`django_backend/nassav/translator/OllamaTranslator.py:40-43,191-205`；`django_backend/nassav/subtitles/asr_backend.py:366-376`；`django_backend/nassav/subtitles/model_runtime.py:263-273`；`django_backend/nassav/subtitles/translation.py:376`
- **狀態**：Confirmed ｜ **嚴重程度**：`P1` ｜ **證據可信度**：高 ｜ **預估修復成本**：中 ｜ **回歸風險**：中
- **實際證據**：`runner.py:272-281` 在進入 `backend.guard_translation` 前即分派至 `entities.py`，而 `entities.py:283-299` 直接實例化 `OllamaTranslationProvider` 呼叫 `SHARED_ENDPOINT`（硬編碼 `keep_alive: "1m"` 於 `translation.py:376`），將 `nassav-hymt3:7b-q4` 留駐於共享 Ollama 且不持有 `gpu_lease`。`nassav/translator/OllamaTranslator.py:40-43,191-205` 亦無鎖直連共享 Ollama。一旦共享 Ollama 有模型殘留，`ScopedOllamaRuntime.open()`（`model_runtime.py:265-273`）會拒絕啟動私有受控實例而退回共享端點，且 `ASRBackend`（`asr_backend.py:366-376`）在 `free_vram() < 3072 MiB` 時最長阻塞輪詢 **120 秒** 後於 `auto` 模式靜默退回 CPU。
- **問題形成原因**：字幕主翻譯已於後續 Phase 納入 `gpu_lease` 與 `ScopedOllamaRuntime`，但角色詞庫抽取與標題翻譯未納入同一租約與生命週期管理。
- **目前與未來影響**：執行角色詞庫或標題翻譯後立刻跑字幕 ASR，將觸發 120 秒等待與 CPU 降級，體感辨識速度大幅下降（7–20 倍）。
- **建議修復方式**：讓 `entities.py` 透過 `backend.guard_translation`／`ScopedOllamaRuntime` 執行並在結束時釋放模型，同時讓 `OllamaTranslator` 協調 `gpu_lease` 或提供統一卸載機制。
- **驗證方法**：建立 VRAM 與執行耗時基準（先跑角色抽取或標題翻譯，再跑同一支影片 ASR），確認 `asr-diagnostics.json` 顯示全程 CUDA 且等待時間 < 2 秒。

### `TD-007` — AI 字幕管線多處效能放大器（12 次模型重載、重複編排、重複雜湊與膨脹磁碟快照）

- **所屬模組**：AI Subtitle Subsystem
- **檔案路徑與行號**：`django_backend/nassav/subtitles/advanced.py:64-133`；`runner.py:319,372-380`；`asr_backend.py:188-190,275-282`；`recognition_recovery.py:219-248,298-334`；`postprocess.py:55-62,226-240`；`service.py:254-270`
- **狀態**：Confirmed ｜ **嚴重程度**：`P1` ｜ **證據可信度**：高 ｜ **預估修復成本**：中 ｜ **回歸風險**：中
- **實際證據**：
  1. `advanced.py:64-133`（`repair_japanese`）當 `rerecognize="yes"` 時，針對最多 12 個片段各啟動 1 次 `ffmpeg` 與 1 次 `engine.generate_subtitles(..., profile="extreme")`，造成最多 **12 次** `ggml-large-v3-q5_0.bin`（1.08 GB）與 VAD 重載。
  2. `runner.py:319` 執行一次 `engine.generate_subtitles(video, "ja")` 後，`372-380` 又依語言最多再呼叫 `engine.generate_subtitles` 1–3 次。
  3. `asr_backend.py:188-190` 每次啟動皆以 `hashlib.file_digest` 重算全部 CUDA DLL 與 `whisper-cli.exe` 雜湊（未經 `VerifiedAssetDigests` 跨檔快取）。
  4. `recognition_recovery.py:219-248` 在每個視窗迴圈內讀取完整 WAV 位元組並呼叫 `arguments(...)`；心跳期間（`298-334`、`asr_backend.py:275-282`）每次重讀 16 KB 日誌並掃描所有待處理視窗 JSON 進行解析、驗證與原子寫入。
  5. `postprocess.py:55-62,226-240` 將完整 `timing-cache`（含所有 token `units`）重複嵌進最多 5 份 `.history.json`（上限 64 MB），且 `service.py:254-270` 每次任務前將 sidecars + `timing-cache` + `.history.json` Base64 編碼寫入 `pending.json`。
- **問題形成原因**：各 Phase 逐步加上安全回復、雙語對齊與版本快照，未對批次上限、跨視窗共用計算與快照去重做整體節流。
- **目前與未來影響**：高雜訊影片或啟用日文修復時辨識時間成倍拉長，磁碟寫入量暴增。
- **建議修復方式**：先建立固定測試影片的基準耗時，再依序最佳化：(a) 將 `repair_japanese` 多片段合併為單次批次辨識或共用單一 `whisper-cli` 呼叫；(b) `verified_runtime` 雜湊依 `(path, mtime_ns, size)` 快取；(c) `.history.json` 與 `pending.json` 改引用內容定址 SHA-256 而非內嵌重複完整 JSON。
- **驗證方法**：以同一部基準影片比較修正前後 `asr-diagnostics.json` 各階段耗時與磁碟寫入位元組數，且確保字幕輸出與斷點測試全數通過。

### `TD-008` — 資料庫高頻排序／篩選欄位缺少索引，且 SQLite 下 `select_for_update()` 為無效空操作

- **所屬模組**：Django Backend（ORM Models / Database）
- **檔案路徑與行號**：`django_backend/nassav/models.py:275-317,359-370`；`analytics_models.py:32-49`；`subtitle_models.py:9-27`；`photo_models.py:8-29`；`django_project/settings.py:184-194`；`resource_editing.py:73`；`analytics_service.py:226,519,612,636`；`subtitle_views.py:97,174,286`；`subtitles/service.py:167`；`xvideo/views.py:434`
- **狀態**：Confirmed ｜ **嚴重程度**：`P1` ｜ **證據可信度**：高 ｜ **預估修復成本**：低~中 ｜ **回歸風險**：低
- **實際證據**：
  - `AVResource` 常用於排序／篩選的 `metadata_updated_at`（亦為 `Meta.ordering`）、`metadata_created_at`、`video_saved_at`、`created_at` 皆無 `db_index=True`，且無 `(file_exists, -video_saved_at, avid)` 複合索引；`series` 僅存於 `metadata` JSON 內；`VideoDailyStat.target`、`SubtitleJob.(state, updated_at)`、`Photo.(is_favorite, viewed_at, title)` 皆無索引；`Photo.tags`/`albums` 存於 `JSONField` 迫使 Python 全表掃描（`photo_views.py:41-69`）。
  - `settings.py:184-194` 對 SQLite 未設定 `CONN_MAX_AGE`（每請求重跑 `PRAGMA journal_mode=WAL;`），而 `resource_editing.py`、`analytics_service.py`、`subtitle_views.py`、`subtitles/service.py`、`xvideo/views.py` 依賴 `select_for_update()` 做併發鎖定；在 SQLite 中 `select_for_update()` 為空操作且交易預設 `DEFERRED`，多程序（API + Celery）同時讀後寫仍可能拋出 `OperationalError: database is locked`。
- **問題形成原因**：資料表隨功能追加演化，並同時支援 SQLite 與可選 PostgreSQL，未針對 SQLite 鎖語意與高頻查詢補齊遷移索引。
- **目前與未來影響**：資源庫或照片庫成長後列表排序退化為全表掃描；高併發寫入時 SQLite 有機率鎖庫失敗。
- **建議修復方式**：為上述高頻查詢／排序欄位新增 Django Migration 索引；評估為 SQLite 開啟 `BEGIN IMMEDIATE`（或於關鍵短寫入交易捕捉並退避重試 `OperationalError`）。
- **驗證方法**：執行 `makemigrations --check`、資料庫遷移測試與 `EXPLAIN QUERY PLAN` 確認索引命中。

### `TD-009` — 同步 HTTP 路徑上的高成本磁碟掃描、無上限查詢、N+1、`time.sleep(2)` 與刮削快取未失效

- **所屬模組**：Django Backend（Views / Services / Serializers / Cache）
- **檔案路徑與行號**：`django_backend/nassav/storage_stats.py:47-62,103-178`；`serializers.py:147-162`；`views.py:585-586,790-791,1489,1507-1508,2068`；`photo_views.py:41-69`；`analytics_service.py:324,443,508,597-606`；`tasks.py:392-401`；`source/SourceManager.py:202,284`；`scraper/ScraperManager.py:56,74`
- **狀態**：Confirmed ｜ **嚴重程度**：`P1` ｜ **證據可信度**：高 ｜ **預估修復成本**：中 ｜ **回歸風險**：低~中
- **實際證據**：
  - `StorageStatsView` 每次 HTTP GET 同步對 6 個媒體目錄執行 `root.rglob("*")` + `.stat()`，並先掃描全部 `.mp4` 才分頁切片。
  - `ResourceSummarySerializer.get_thumbnail_url`（`serializers.py:147-162`）對每筆序列化資源執行磁碟 `exists()` 與 `stat().st_mtime`（單頁最多 200 筆，收藏詳情無上限）。
  - `ActorsListView`／`GenresListView` 未限制 `page_size` 上限且未防護非數字 `int(...)`（500 錯誤）；`list_collections`/`get_collection_detail`/`export_data` 無分頁；`PhotosView.get` 全表掃描 `tags`/`albums`；`analytics_service.overview` 於迴圈內查詢 `AchievementRecord`（N+1）；`ResourceMetadataView.get` 缺 `prefetch_related("actors", "genres")`；`ResourcesBatchView.post`（`views.py:2068`）於 HTTP 請求週期內同步 `time.sleep(2)`；`tasks.get_full_task_queue` 迴圈內每次新建 Redis 連線。
  - `SourceManager`（`source_info:{AVID}`）與 `ScraperManager`（`scraper_metadata:{AVID}`）快取 3600 秒，但在刪除／刷新資源時從未清除快取，導致刷新仍讀到 1 小時內舊資料。
- **問題形成原因**：列表序列化、統計與批次處理為求快速實作而直接做同步計算與快取，未設上限與失效鉤子。
- **目前與未來影響**：媒體庫大時請求延遲飆升、worker 執行緒遭 `sleep` 佔用、使用者刷新資源可能看到過期中繼資料。
- **建議修復方式**：為分頁端點加上限與輸入驗證；為 `StorageStatsView` 加上短 TTL 快取或背景更新；補齊 `prefetch_related` 與單次批量查詢；刪除／刷新資源時同步刪除 `source_info:*` 與 `scraper_metadata:*` 快取鍵。
- **驗證方法**：撰寫快取失效測試、無效 `page_size` 邊界測試，並比對列表／統計 API 回應時間與 SQL 查詢次數。

### `TD-010` — 前端 Vue 3 `onUnmounted` 於 ref 歸零後才清理 `hls.js`／`<video>`，加上多處監聽器與計時器洩漏

- **所屬模組**：Vue Frontend（Player / Theater / Views）
- **檔案路徑與行號**：`vue_frontend/src/composables/useCardHoverPreview.js:182-183,374-376`；`SimpleTheaterMode.vue:430,438-439`；`DownloadedReelTheater.vue:1901-1918`；`QuadTheaterMode.vue:148-153,482-486`；`XVideoDetailView.vue:266-269`；`ConfirmDialog.vue:63-71`；`ActorsView.vue:282-285`（及 `GenresView.vue:230-233`、`PublishersView.vue:142-145`、`SeriesView.vue:142-145`、`XGroupsView.vue:27,47-48`、`XVideosView.vue:67,151-152`、`ResourceDetailView.vue:324`）
- **狀態**：Confirmed ｜ **嚴重程度**：`P1` ｜ **證據可信度**：高 ｜ **預估修復成本**：低~中 ｜ **回歸風險**：低
- **實際證據**：
  - 在 Vue 3 中模板 ref 會在 `onUnmounted` 執行前被重設為 `null`。`useCardHoverPreview.js:374-376` 在 `onUnmounted` 呼叫 `stopPreview()`（讀取 `videoRef.value`）以及 `SimpleTheaterMode.vue:430,438-439` 在 `onUnmounted` 呼叫 `cancelTheaterVideoLoad(videoSlotARef.value)`，此時 ref 已經是 `null`，導致 `hls.destroy()` 與串流中止被跳過。
  - `DownloadedReelTheater.vue:1901-1918` 卸載時僅暫停 `currentVideoRef` 而未釋放整個播放器池；`QuadTheaterMode.vue` 關閉或卸載時只暫停不釋放 HTTP Range 連線；`XVideoDetailView.vue:266-269` 卸載未清除 `<video>` `src`。
  - `ConfirmDialog.vue:63-71` 掛載了 `document.addEventListener('keydown', ...)` 與修改 `document.body.style.overflow = 'hidden'`，卻無 `onBeforeUnmount`／`onUnmounted` 復原與移除；6 個列表 View 與 `ResourceDetailView.vue` 的 `setTimeout` 亦未於卸載時清除。
- **問題形成原因**：混淆了 Vue 3 `onBeforeUnmount`（ref 仍存在）與 `onUnmounted`（ref 已清空）的生命週期時機，且部分元件缺少統一的清理註冊。
- **目前與未來影響**：長時間瀏覽懸停預覽、劇院切換或中斷確認框後，會殘留 `hls.js` 實例、背景 Range 下載連線與全域按鍵鎖定／頁面捲動鎖死。
- **建議修復方式**：將所有依賴模板 ref 的影片與 `hls.js` 清理移至 `onBeforeUnmount`（或保存 DOM 元素參考）；為 `ConfirmDialog.vue` 補上 `onBeforeUnmount` 復原捲動與移除監聽；統一清除計時器。
- **驗證方法**：於 `vue_frontend/tests/` 補上元件卸載清理單元測試（或以瀏覽器 DevTools Memory/Network 確認切換路由後無殘留 `hls` 實例與 Range 請求）。

### `TD-011` — Remote Access 信令 12 連線槽位未驗證 DoS、缺乏限流，與配對邀請過早失效

- **所屬模組**：Remote Access（Cloud Worker / Agent / Host）
- **檔案路徑與行號**：`remote-access/cloud/worker.js:10-19,33,89,140,175,186,208-217,264`；`remote-access/agent/authority.mjs:37,64,70`；`vue_frontend/src/transport/remote-host.js:103-106`；`remote-access/agent/server.mjs:30-66,166,184-185,259-260`；`remote-access/agent/api-bridge.mjs:133,163-177`；`vue_frontend/src/transport/webrtc-adapter.js:23-24,34`
- **狀態**：Confirmed ｜ **嚴重程度**：`P1` ｜ **證據可信度**：高 ｜ **預估修復成本**：中 ｜ **回歸風險**：中
- **實際證據**：
  - `worker.js:175` 限制單一房間最多 12 個 WebSocket，任何知道房間 ID 的未認證連線者都可開滿 12 個連線並維持 10 秒輪替占用，阻斷合法主機／客戶端信令；`/rooms`、`/access/:room`、`/ice/:room` 認證檢查與 WebSocket `auth` 幀均無暴力破解限流；非瀏覽器請求省略 `Origin` 可繞過 `worker.js:10-19` 檢查。
  - `authority.mjs:64` 在收到 `offer` 時即清除 `this.invite = null`（早於第 70 行 `approve()`），導致配對失敗或搶連時邀請碼提前作廢；`remote-host.js:103-106` 對 `join` 上限 4 個 peer 卻未在逾時後回收未完成配對的 `peers` 條目。
  - `server.mjs:30-66` 獨立執行模式下將 ECDSA 私鑰與全部 Token 明文寫入 `state.json`，且第 `259-260` 行登出路徑比對僅精確匹配 `'/nassav/api/auth/logout'`（帶 `/` 或 query 會漏撤銷）；`api-bridge.mjs:163-177` 將共用 cookie `boot` Promise 綁定至第一個請求的 `AbortSignal`；`webrtc-adapter.js:23-24` 拒絕非字串 `config.data`（導致遠端 WebRTC 無法上傳 `FormData`）。
- **問題形成原因**：遠端 P2P 模組強調零設定配對與輕量 Worker，對惡意連線占位、異常重試與傳輸邊界案例防護不足。
- **目前與未來影響**：房間 ID 外洩即可阻斷遠端存取；配對偶發中斷會永久消耗邀請與占用 host peer 槽位；遠端模式下封面／字幕等 `FormData` 上傳失敗。
- **建議修復方式**：為 `worker.js` 加入未認證 WebSocket 佔位限制（例如單 IP／單未認證逾時縮短、分離已認證與未認證上限）與認證失敗退避；將 `this.invite = null` 移至配對核准完成或明確撤銷後；在 `remote-host.js` 同步清除逾時 peer；修正登出前綴比對與 `cookieState.boot` 獨立 `AbortController`。
- **驗證方法**：擴充 `remote-access/tests/` 覆蓋連線槽位占滿恢復、失敗 `offer` 不提前作廢邀請、`FormData`/登出路徑與 `AbortSignal` 隔離測試。

### `TD-012` — Electron IPC Handler 欠缺 `event.sender` 與輸入驗證、主視窗未封鎖權限請求

- **所屬模組**：Electron Desktop（`main.ts`）
- **檔案路徑與行號**：`desktop/src/main/main.ts:173-250,333,343,392,480`；`desktop/src/main/remote-integration.ts:90-92`
- **狀態**：Confirmed ｜ **嚴重程度**：`P1` ｜ **證據可信度**：高 ｜ **預估修復成本**：低 ｜ **回歸風險**：低
- **實際證據**：僅 `desktop:remote`（`152-172`）與 `desktop:open-logs`（`196-202`）驗證了 sender，其餘 9 個以上 IPC handler（包含 `submit-setup`、`select-video-directory`、`select-data-directory`、`retry`、`restart`、`lan-get`/`lan-set`、`window-get-state`/`set-fullscreen`/`set-borderless`）皆未檢查 `event.sender` 與參數型別（`submit-setup` 直接將未驗證物件交給 `makeDesktopConfig`，可拋出未捕獲例外）。`splashWindow` 與 `mainWindow` 共用同一 `preload.js`，`splashWindow`（`allowedOrigin = null`）於第 `480` 行允許導覽至任意 `file:` URL，且 `main.ts` 未像 `remote-integration.ts:90-92` 一樣設定 `setPermissionRequestHandler` 拒絕攝影機／麥克風／通知等權限。
- **問題形成原因**：先針對遠端整合補齊安全檢查，未回頭統一套用至既有的視窗與安裝設定 IPC。
- **目前與未來影響**：縱深防禦不足；若渲染層受污染或誤導覽至本機檔案，將取得重啟、改寫設定與開啟 LAN 權限。
- **建議修復方式**：建立共用 `assertTrustedSender(event, expectedWebContents)` 與參數型別檢查；為預設 session 設定 `setPermissionRequestHandler`（預設拒絕）；收緊 `splashWindow` 僅允許載入自家 `splash.html`。
- **驗證方法**：擴充 `desktop/tests/` 驗證未授權 sender／子框架與無效 payload 遭拒絕。

### `TD-013` — 後端上帝模組、三套分歧刪除實作、`refresh_m3u8` 參數失效與 174 處寬泛例外處理

- **所屬模組**：Django Backend（Views / Services / Tasks / Source）
- **檔案路徑與行號**：`django_backend/nassav/views.py:1734-1766,1782-1862,1871-1974,2150-2405`；`resource_service.py:246-253,314-350,683-704`；`tasks.py:23-111,136-394,489-679,832-833,975-1096`；`serializers.py:5-23,142-162`；`source/SourceManager.py:250-262,326-335`
- **狀態**：Confirmed ｜ **嚴重程度**：`P2` ｜ **證據可信度**：高 ｜ **預估修復成本**：高 ｜ **回歸風險**：中
- **實際證據**：`views.py` 達 2,734 行、`tasks.py` 達 1,276 行；資源／影片刪除邏輯分別存在於 `DeleteResourceView.delete`（重複 `unlink` `mp4_path` 兩次）、`ResourcesBatchView.post`（漏刪縮圖）與 `ResourceService.delete_resource`（漏刪 `.jpeg`/`.png`/`.webp` 封面、縮圖與 `resource_backup`）三處且互不相容；`RefreshResourceView.post`（`1791-1803`）解析 `refresh_m3u8` 後卻未傳給 `resource_service.refresh_resource`；非遷移 `.py` 檔存在 **174 處** `except Exception`（含靜默 `pass`）；`tasks.py` 內含多處 `__import__("time")`／`__import__("json")`。
- **問題形成原因**：長期將新 API 與批次操作直接堆疊進 `views.py`/`tasks.py`，未先抽取領域服務。
- **目前與未來影響**：單次刪除殘留孤兒檔案；`refresh_m3u8=false` 選項失效；例外吞噬掩蓋真實錯誤（如 `TD-003`）。
- **建議修復方式**：先集中收斂資源刪除與刷新至 `ResourceService`（確保行為一致與冪等），再逐步將 `views.py` 按領域拆分為獨立 View 模組；清除無意義的 `__import__` 與關鍵路徑 `except Exception: pass`。
- **驗證方法**：針對統一後的 `delete_resource` 與 `RefreshResourceView` 驗證多副檔名封面、縮圖、備份與 `refresh_m3u8` 行為。

### `TD-014` — AI 字幕 `runner.py` 深度 monkey-patch `uav_downloader` 與殘留廢棄路徑

- **所屬模組**：AI Subtitle Subsystem
- **檔案路徑與行號**：`django_backend/nassav/subtitles/runner.py:156,159,188-439`；`pipeline.py:51-59`；`postprocess.py:15-16,115-118`；`files.py:44-79`；`service.py:110-116,283-291`
- **狀態**：Confirmed ｜ **嚴重程度**：`P2` ｜ **證據可信度**：高 ｜ **預估修復成本**：高 ｜ **回歸風險**：高
- **實際證據**：`runner.py` 在執行期覆寫 `uav_downloader.subtitles.engine` 約 **14 個私有函式與符號**（`_run_whisper_cli_batch`、`_whisper_cli_batch_args`、`_parse_whisper_cli_payload` 等）；`OPERATIONS` 仍保留 `realign` 與 `optimize` 卻在 `postprocess.py:115-118` 無條件拋出 `ValueError`；`files.py` 與 `service.py` 仍維護 `legacy=True` 雙份 sidecar 鏡像寫入。
- **問題形成原因**：為在不改動上游固定版 `uav_downloader` 的前提下快速疊代多階段字幕修復與翻譯，選擇以 runtime monkey-patch 介入。
- **目前與未來影響**：任何 `uav_downloader` 版本微調都可能靜默破壞字幕管線，且程式碼閱讀與除錯成本極高。
- **建議修復方式**：短期僅清理明確死路徑（`realign`/`optimize`）；長期於 Phase 4 評估將核心 ASR／對齊邏輯逐步內聚或定義明確介面契約，勿貿然全面重寫。
- **驗證方法**：任何變動前後皆須先通過完整 `django_backend/tests/test_subtitles*.py` 與時間軸證據回歸測試。

### `TD-015` — 前端單一來源收斂後仍遺留雙入口與 AST 修補工具鏈

- **所屬模組**：Vue Frontend & Desktop Build Scripts
- **檔案路徑與行號**：`vue_frontend/package.json:8-9`；`vue_frontend/scripts/current-frontend.mjs:1-32`；`vue_frontend/vite.insights.config.js:5-33`；`desktop/scripts/install-insights-addon.mjs:24-33`；`desktop/scripts/*-adapter.mjs`；`vue_frontend/src/views/HomeView.vue`；`vue_frontend/tests/insights-packaged.test.js:22-25`
- **狀態**：Confirmed ｜ **嚴重程度**：`P2` ｜ **證據可信度**：高 ｜ **預估修復成本**：中 ｜ **回歸風險**：低~中
- **實際證據**：`vue_frontend` 已切換為純原始碼 Vite 建置，但工作樹仍保留 `current-frontend.mjs`（註解仍寫 `never src/App.vue`）、`vite.insights.config.js`、8 支耦合舊打包產物的 AST `*-adapter.mjs`、10 支一次性熱修腳本（`install-insights-backend.mjs`、`repair-*.mjs` 等）、`HomeView.vue` 孤兒頁面，以及 `home-feed/`、`photo-library/` 兩套原生 JS 目錄（目前被 `HomeFeedView.vue`/`PhotoLibraryView.vue` 橋接導入）；數個前端測試仍直接讀取 `../node_modules/.pnpm/` 內部目錄。
- **問題形成原因**：單一來源整合剛完成，舊階段工具鏈與橋接目錄尚未系統性封存或清理。
- **目前與未來影響**：誤導維護者與 AI Agent（仍以為需修補打包產物），且依賴 `.pnpm` 內部結構的測試易因套件升級而斷裂。
- **建議修復方式**：盤點並移除確認不再使用的 `current-frontend.mjs`、`*-adapter.mjs`、一次性熱修腳本與 `HomeView.vue`；將 `insights-packaged.test.js` 等改用標準模組匯入。
- **驗證方法**：清理後執行 `vue_frontend` `pnpm run check` 與 `desktop` `corepack pnpm run check`。

### `TD-016` — 前端 Tailwind 色彩 Token 錯配、硬編碼色碼、響應式斷點衝突、`v-html` 與重複輪詢

- **所屬模組**：Vue Frontend（UI / Styles / Stores）
- **檔案路徑與行號**：`vue_frontend/tailwind.config.js:8-16`；`LoginView.vue:29,49-61`；`PlaybackWallView.vue:582,596,605`；`ConfirmDialog.vue:197,210`；`EmptyState.vue:21-23`；`lib/tablet-layout.js:41-57`；`App.vue:142`；`Navbar.vue:479`；`DownloadQueueMini.vue:31-45`
- **狀態**：Confirmed ｜ **嚴重程度**：`P2` ｜ **證據可信度**：高 ｜ **預估修復成本**：低~中 ｜ **回歸風險**：低
- **實際證據**：
  - `tailwind.config.js:8-16` 定義 `bg-primary`、`text-primary` 等鍵名，Tailwind 會產生 `bg-bg-primary`／`text-text-primary`，但 `LoginView.vue`、`PlaybackWallView.vue` 等直接寫 `bg-secondary`、`bg-primary`（在該等頁面未定義）。
  - 9 個元件／頁面存在硬編碼十六進位色碼（`ConfirmDialog.vue`、`ResourceCard.vue`、`ResourceDetailView.vue`、`AddResourceView.vue`、`DownloadsView.vue`、`RecommendationsView.vue`、`ResourcesView.vue`、`SettingsView.vue`、`HomeView.vue`），違反 `AGENTS.md` 規範。
  - `EmptyState.vue:21-23` 對任何以 `<svg` 開頭的 `icon` prop 使用 `v-html`，具潛在 XSS 風險。
  - `usePhoneLayout` 將平板（>=901px）視為手機佈局，而 `App.vue`/`Navbar.vue` 在 `900px` 才切換側邊欄與頂部欄，導致平板寬度同時呈現側邊欄與手機版排版。
  - `DownloadQueueMini.vue:31-45` 即使在 `wsStore.connected === true` 時仍每 3 秒輪詢 `taskApi.getQueueStatus()`。
- **問題形成原因**：多次快速新增頁面與平板支援，未統一 Tailwind 設計 Token 與全域斷點。
- **目前與未來影響**：部分頁面背景類別無效、平板模式排版衝突、不必要的背景 HTTP 輪詢。
- **建議修復方式**：對齊 `tailwind.config.js` Token 別名或元件類別；抽換硬編碼色碼；限制 `EmptyState.vue` 僅支援預設圖示名稱或靜態元件；統一斷點並讓 `DownloadQueueMini` 遵循 WS 連線狀態。
- **驗證方法**：`vue_frontend` `pnpm run build` + `lint`，並於桌面與平板視口檢視視覺與 Network 請求。

### `TD-017` — 後端 CI 失效、未 mock Ollama 測試、測試排除項與過寬 Frontend ESLint

- **所屬模組**：Tests / CI / Lint
- **檔案路徑與行號**：`django_backend/.github/workflows/ci.yml:26,31`；`django_backend/tests/test_translator.py:45-276`；`test_translator_manager.py:40-191`；`test_translation_cleaning.py:93`；`vue_frontend/package.json:12,14`；`vue_frontend/eslint.config.js:20,30-35`；`desktop/package.json:13`；`desktop/tsconfig.json:15`；`.pre-commit-config.yaml:48-74`
- **狀態**：Confirmed ｜ **嚴重程度**：`P2` ｜ **證據可信度**：高 ｜ **預估修復成本**：中 ｜ **回歸風險**：低
- **實際證據**：`ci.yml` 執行不存在的 `pip install -r requirements.txt` 與錯誤的 `python manage.py test -v 2`（且未設 `NASSAV_CONFIG_PATH`）；3 支翻譯測試檔直接連線本機 Ollama 導致無 Ollama 時預設 `pytest` 失敗；13 個後端模組（含 7 個管理命令與 6 個業務模組）及 24/27 個 Vue View、6/16 個 Pinia store 無測試覆蓋；`vue_frontend/package.json` 排除 `focus-training.test.ts` 且 `check` 未含 `typecheck`；`eslint.config.js` 關閉 `no-undef` 與 `no-unused-vars`；`desktop/package.json` 排除 `remote-host-smoke.cjs`。
- **問題形成原因**：開發重心在功能交付，CI 與測試護欄未隨 `uv`／`pytest`／TS 演進同步更新。
- **目前與未來影響**：自動化防護網形同虛設，難以在重構前偵測回歸。
- **建議修復方式**：修正 `ci.yml` 改用 `uv sync` + `pytest`；將實機 Ollama 測試加上環境標記或 mock 化；補齊 `vue_frontend` `typecheck` 與合理 ESLint 規則。
- **驗證方法**：離線環境執行完整 `pytest`、`vue_frontend` `pnpm run check` 與 `desktop` `corepack pnpm run check`。

### `TD-018` — 後端無用依賴／清華鏡像鎖死、桌面打包硬編碼本機路徑與設定範本漂移

- **所屬模組**：Dependencies / Build & Ops
- **檔案路徑與行號**：`django_backend/pyproject.toml:16-26,53-55`；`django_backend/uv.lock`；`desktop/scripts/stage-native-runtime.mjs:23-55,114-125`；`desktop/third-party/manifest.json:4-52`；`scripts/dev-local.ps1:45,48,177,227-233`；`django_backend/config/template-config.yaml:95,104,118` vs `compose-config.example.yaml:55,64,78`
- **狀態**：Confirmed ｜ **嚴重程度**：`P2` ｜ **證據可信度**：高 ｜ **預估修復成本**：中 ｜ **回歸風險**：低~中
- **實際證據**：`pyproject.toml` 在正式依賴包含 `pip`、`selenium`（已改用 Byparr）、`websockets`（0 引用）、`daphne`（所有入口皆用 `uvicorn`）、`bs4` 轉接包，並將清華 PyPI 鏡像設為 `default = true` 寫死進 `uv.lock`；`desktop/scripts/stage-native-runtime.mjs` 硬編碼開發者本機 WinGet 版本路徑（如 `Python314`、`Redis-8.10.1`）與無自動下載來源的 SHA-256；設定範本間的 `Translator.active`（`hunyuan-mt` vs `qwen2.5:7b`）與 `browser_fetch_strategy` 不一致。
- **問題形成原因**：本機開發環境快速打包與歷史依賴未定期修剪。
- **目前與未來影響**：海外或企業網路建置 Docker 映像慢或失敗；其他機器幾乎無法重現 Windows 桌面版打包；新部署者依不同範本會得到相異預設值。
- **建議修復方式**：移除無用依賴並恢復官方 PyPI 為預設（鏡像改為選用環境變數）；統一設定範本預設值；為桌面第三方執行檔提供可配置的來源 URL 或下載指引。
- **驗證方法**：`uv lock --check`、`docker compose build` 與新環境 `stage-native-runtime.mjs` 檢查。

### `TD-019` — 文件與單一來源現況漂移、跨套件版本不一致與 `TwitterMediaHarvest` MPL-2.0 標註缺漏

- **所屬模組**：Documentation / Licensing / Hygiene
- **檔案路徑與行號**：`docs/ai/PROJECT_STATUS.md:21,31`；`docs/ai/UI_MAP.md:3-8,35-79`；`ROADMAP.md:29`；`docs/desktop-insights.md:23-33`；`docs/desktop-windows.md:3-4`；`django_backend/tests/README.md:241,371,424`；`README.md:237-239`；`vue_frontend/src/components/settings/ExtensionDownloadPanel.vue:25-28`；`remote-access/cloud/.remote-worker-check/`；`remote-access/desktop/frontend-sync.mjs:11,38`
- **狀態**：Confirmed ｜ **嚴重程度**：`P3` ｜ **證據可信度**：高 ｜ **預估修復成本**：低 ｜ **回歸風險**：無
- **實際證據**：多份文件仍稱 `feat/single-source-frontend` 未合併或指導開發者修改 `*-adapter.mjs`（實則已於 `dcd4329e` 合併回 `main`）；`django_backend/tests/README.md` 仍寫 `manage.py test`；各子專案版本號分歧（`1.3.5` / `0.2.0` / 無 / `v3.0-dev`）；`TwitterMediaHarvest/` 採 **MPL-2.0** 授權，但 `README.md` 與前端擴充下載介面未註明上游作者、倉庫 URL 與 MPL-2.0 授權；`remote-access` 追蹤了 `.remote-worker-check/` 建置產物並殘留舊 `nyxia` 命名。
- **問題形成原因**：文件與授權致謝未在每次架構整併後同步校對。
- **目前與未來影響**：誤導協作與開源合規風險。
- **建議修復方式**：批次更新文件與測試指令、補上 `TwitterMediaHarvest`（Elton H.Y. Chou / MPL-2.0）致謝連結，並從 Git 移除追蹤的檢查產物。
- **驗證方法**：比對文件路徑、指令與連結有效性。

---

## 5. 尚待驗證問題（Suspected）與可選改善（Improvement）

### 5.1 尚待驗證問題（Suspected）

| 編號 | 問題名稱 | 所屬模組 | 檔案路徑與行號 | 優先級 | 疑慮說明與驗證方法 |
| --- | --- | --- | --- | --- | --- |
| `SUS-001` | `finish_cues` 於翻譯後修改 `.ja.srt` 可能導致 `translation_signature` 快取失效 | AI Subtitle Subsystem | `django_backend/nassav/subtitles/runner.py:372-380,402-408` | `P1` | `finish_cues` 在 line 373 翻譯之後才正規化 `.ja.srt`，line 407 僅更新 `ja` 的 `srt_sha256` 而未更新 `en`/`zh-TW` 的 `translation_signature`。因簽章計算位於外部 `uav_downloader` 未直接檢視內部實作，暫列 Suspected；可透過連續兩次執行同影片 `generate` 觀察第二次是否誤觸發重譯驗證。 |
| `SUS-002` | `whisper-cli.exe` v1.9.1 CUDA12.4 缺少 `sm_120` 編譯架構可能導致新顯卡 JIT/啟動延遲 | AI Subtitle Subsystem | `django_backend/doc/subtitles.md:73-74`；`asr_backend.py` | `P1` | 文件已記載官方 v1.9.1 CUDA12.4 未編譯 `sm_120`，於 RTX 50 系列等新卡上可能出現 PTX JIT 編譯額外耗時，需實際於目標 GPU 量測冷啟動與首窗耗時確認。 |
| `SUS-003` | `SourceBase.download_file` 允許自動重導向未二次驗證目標主機 | Django Backend (Network) | `django_backend/nassav/source/SourceBase.py:271` | `P2` | `allow_redirects=True` 在刮削外站圖片／檔案時未對重導向目標做內網 IP 黑名單過濾；因下載 URL 多源自配置來源而非任意使用者輸入，風險程度需視外部來源可控性進一步驗證。 |
| `SUS-004` | `TaskConsumer.task_update` 對每個推播事件重複查詢 Session DB | Django Backend (Channels) | `django_backend/nassav/consumers.py:84-85` | `P2` | 每個 WebSocket 廣播訊息皆透過 `_require_session()` 查詢資料庫確認 Session 有效；在大量任務進度推播與多連線同時開啟時可能放大 SQLite 讀取負載，需以壓測驗證實際 QPS 影響。 |

### 5.2 可選改善機會（Improvement）

| 編號 | 改善項目 | 所屬模組 | 檔案路徑與行號 | 優先級 | 說明 |
| --- | --- | --- | --- | --- | --- |
| `IMP-001` | 收斂 `translation.py` 單階段重複構建 Prompt 與 4 次 SQLite 查詢 | AI Subtitle Subsystem | `django_backend/nassav/subtitles/translation.py:160-200` | `P3` | `stage_result()` 對單一 cue 重算 `cache_key()` 3–4 次並執行多次 SQLite `SELECT`，雖絕對耗時僅約 0.04–0.46s（12–233 cues），仍可合併鍵計算與查詢使程式碼更簡潔。 |
| `IMP-002` | 清除冗餘 API 雙斜線路由與舊 `LocalSerializerMethodField` | Django Backend | `django_backend/nassav/urls.py:155-232`; `serializers.py:5-23` | `P3` | 確認前端均無依賴後，可收斂重複的斜線路由與手寫的 `SerializerMethodField` 替代類。 |
| `IMP-003` | 統一 `remote-access` 內殘留 `nyxia` 命名與過期房間輪替策略 | Remote Access | `remote-access/agent/server.mjs:166,184-185`; `frontend-sync.mjs:11,38` | `P3` | 29 天房間輪替會清空 `signalTokens` 使已配對瀏覽器設定檔失效，未來可提供溫和輪替提示或 Token 遷移機制。 |

---

## 6. 各模組的風險分析

- **Django Backend（高風險）**：集中於 `views.py`（2,734 行）與 `tasks.py`（1,276 行）之歷史技術債，同時暴露 P0 路徑穿越（`TD-001`）、失效任務（`TD-003`）、`SECRET_KEY` 預設值（`TD-005`）與同步阻塞查詢（`TD-009`）。建議優先修補安全與壞掉的任務，不急於全量重構 `views.py`。
- **AI Subtitle Subsystem（高風險／高敏感）**：核心強項在於具備完整 `VerifiedWindowStore` 斷點、`OwnedJob`、SQLite `draft/refine` 階段持久與 `NativeTimingEvidenceMatcher` 時間軸證據保護；主要風險來自**外圍資源協調與效能放大**（`TD-006` VRAM 搶佔降級 CPU、`TD-007` 12 次重載與重複入口），嚴禁在未建立效能基準前改動 ASR／翻譯核心演算法。
- **Vue Frontend（中高風險）**：單一來源收斂已完成方向正確，但存在 P0 Docker 建置缺失（`TD-004`）、P1 播放器卸載洩漏（`TD-010`）與殘留 AST 工具鏈（`TD-015`）。
- **Electron Desktop（中高風險）**：安全基線（`contextIsolation`/`sandbox`）已具雛形，但 `LocalGateway` 在 LAN 模式下暴露未認證匯入端點（`TD-002`）與 IPC 缺少 sender 驗證（`TD-012`）屬於低成本高回報的必修項。
- **Remote Access（中高風險）**：ECDSA P-256 挑戰驗證設計良好，但 Cloudflare 信令層無防占位機制（`TD-011`）且配對狀態機邊界脆弱。
- **Build / Test / Docs（中風險）**：CI 損壞與文件漂移（`TD-017`、`TD-019`）讓人工與 AI 協作容易誤判現況。

---

## 7. 優先修復的十大問題

| 排名 | 編號 | 問題摘要 | 優先級 | 預估成本 | 回歸風險 | 入選原因 |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | `TD-001` | `AVResource` 端點路徑穿越與任意目錄／檔案刪除 | `P0` | 低 | 低 | 最高危害資料安全漏洞，且已有同倉庫 `xvideo`/`photo_library` 驗證模式可直接複用 |
| 2 | `TD-002` | `LocalGateway` 未認證匯入端點、無上限 body 與 `URIError` | `P0` | 低 | 低 | 開啟 LAN 存取即對同網段暴露任意覆寫與 DoS，幾行即可修補 |
| 3 | `TD-003` | `batch_translate_titles_task` 查詢不存在欄位 `title` | `P0` | 低 | 低 | 核心批次功能 100% 失敗且靜默吞噬例外 |
| 4 | `TD-004` | `vue_frontend/Dockerfile` 漏複製目錄導致建置失敗 | `P0` | 低 | 低 | 容器部署路徑直接中斷 |
| 5 | `TD-006` | `entities.py`／`OllamaTranslator` 繞過租約導致 VRAM 阻塞與 CPU 降級 | `P1` | 中 | 中 | 直接解釋「近期修改後辨識變慢」的核心架構性資源衝突 |
| 6 | `TD-005` | `SECRET_KEY` 正式模式硬編碼預設值與登入無限流 | `P1` | 低 | 中 | 影響全站 Session 與任務簽章安全性 |
| 7 | `TD-010` | `onUnmounted` ref 歸零導致 `hls.js`／`<video>`／`ConfirmDialog` 洩漏 | `P1` | 低~中 | 低 | 影響長期開啟播放頁與劇院模式的記憶體與連線穩定性 |
| 8 | `TD-008` | 資料庫高頻欄位欠缺索引與 SQLite `select_for_update` 空操作 | `P1` | 低~中 | 低 | 隨資料量成長必定引發查詢退化與鎖庫風險 |
| 9 | `TD-011` | Remote Access 信令 12 槽位未認證 DoS 與配對邀請過早清除 | `P1` | 中 | 中 | 決定遠端 P2P 可用性與抗干擾能力 |
| 10 | `TD-007` | AI 字幕 `repair_japanese` 12 次重載、重複入口與過重磁碟/雜湊 I/O | `P1` | 中 | 中 | 需先建基準再優化，收益顯著 |

---

## 8. 修復成本與風險矩陣

| 象限 | 對應問題編號 | 處置策略 |
| --- | --- | --- |
| **低成本 × 低風險**（立即處理 / Quick Wins） | `TD-001`, `TD-002`, `TD-003`, `TD-004`, `TD-012`, `TD-019` | 納入 Phase 1/2 優先修補，收益極高且幾乎不影響既有功能 |
| **中成本 × 低~中風險**（排入近期計畫） | `TD-005`, `TD-008`, `TD-009`, `TD-010`, `TD-015`, `TD-016`, `TD-017`, `TD-018` | 分批並附帶單元／整合測試落地 |
| **高成本／需基準 × 中~高風險**（嚴格度量後分階段） | `TD-006`, `TD-007`, `TD-011`, `TD-013`, `TD-014` | **必須先建立自動化測試與效能基準**（耗時、VRAM、P95），每次只動單一子模組 |
| **低收益／可選改善**（暫緩） | `IMP-001`, `IMP-002`, `IMP-003` | 不單獨開工；僅於日後觸及該檔案時順帶整理 |

---

## 9. 分階段改善計畫

- **Phase 1 — 重大安全與穩定性修復（P0 + 高急迫 P1）**：修補 `TD-001`、`TD-002`、`TD-003`、`TD-004`、`TD-005`、`TD-012`，並優先處理 `TD-010`（播放器洩漏）與 `TD-011`（信令 DoS／配對修復）。
- **Phase 2 — 低風險技術債清理**：清除已退役的雙入口 AST 工具鏈與孤兒頁（`TD-015`）、修剪後端無用依賴與統一範本（`TD-018`）、同步過期文件與 `TwitterMediaHarvest` MPL-2.0 致謝（`TD-019`）、補齊資料庫基礎索引（`TD-008` 索引部分）。
- **Phase 3 — 效能最佳化（強制「基準先行」）**：
  - **開工前基準**：固定測試影片錄得 `asr-diagnostics.json` 各階段耗時、`nvidia-smi` VRAM 曲線、`StorageStatsView` 與列表 API P95 延遲。
  - **目標項目**：落地 `TD-006`（`entities.py`／`OllamaTranslator` 納入 `gpu_lease` 與卸載）、`TD-007`（合併 `repair_japanese` 批次、快取 CUDA DLL 雜湊、輕量化 `.history.json`/`pending.json`）與 `TD-009`（消除同步 `rglob`、`time.sleep(2)` 與補齊快取失效），每次改動後對比基準數據。
- **Phase 4 — 局部架構重構（僅限高收益邊界）**：統一 `ResourceService` 刪除／刷新邏輯並逐步拆分 `views.py`／`tasks.py`（`TD-013`）；收斂前端 Tailwind Token 與斷點衝突（`TD-016`）；評估 `runner.py` 與 `uav_downloader` 的解耦介面（`TD-014`）。
- **Phase 5 — 建立長期防護機制**：修復 `django_backend/.github/workflows/ci.yml`（`TD-017`）、隔離 Ollama 實機測試、將 `vue_frontend` `typecheck` 與基礎 ESLint 規則納入 `check`、建立核心 API／字幕／桌面測試護欄與定期效能回歸檢核。

---

## 10. 已檢查與未檢查的範圍

### 已檢查範圍

- `docs/ai/`、`README.md`、`ROADMAP.md`、`CHANGELOG.md`、`LICENSE`、`AGENTS.md`、`.pre-commit-config.yaml`、`scripts/`。
- `django_backend/`：`pyproject.toml`、`uv.lock`、`Dockerfile`、`.github/workflows/ci.yml`、`config/*.yaml`、`django_project/`、`nassav/`（含 `views.py`、`tasks.py`、`models.py`、`serializers.py`、`services.py`、`consumers.py`、`auth_views.py`、`resource_service.py`、`storage_stats.py`、`analytics_*`、`photo_*`、`xvideo/`、`recommendation/`、`source/`、`translator/`、`subtitles/` 全數 25 支模組與 `mcp_service.py`）、`tests/` 清單與關鍵翻譯測試。
- `vue_frontend/`：`package.json`、`Dockerfile`、`vite*.config.js`、`tsconfig.json`、`eslint.config.js`、`tailwind.config.js`、`scripts/current-frontend.mjs`、`src/` 大小盤點與播放器／劇院／對話框／列表／遠端傳輸原始碼、`tests/` 清單。
- `desktop/`：`package.json`、`tsconfig.json`、`src/main/`（`main.ts`、`local-gateway.ts`、`remote-integration.ts`、`native-stack-manager.ts`）、`scripts/` 清單與 `stage-native-runtime.mjs` / `install-insights-addon.mjs`、`third-party/manifest.json`。
- `remote-access/`：`package.json`、`cloud/worker.js`、`cloud/wrangler.jsonc`、`agent/*.mjs`、`desktop/*.mjs`、`shared/data-peer.js`、`tests/` 清單。
- `TwitterMediaHarvest/`：`LICENSE`、`package.json`、`webpack.config.mjs` 及打包授權流程。

### 未檢查範圍（依 Phase 0 排除與成本邊界）

- 媒體檔案（影片／封面／頭像）、模型權重（`.bin` / Ollama blobs）、`.venv`／`.subtitle-venv`、`node_modules`、`dist/`、`release/`、`db.sqlite3`、日誌檔案。
- 外部固定依賴套件 `uav_downloader` 內部原始碼（僅從 `runner.py` 與既有報告介面邊界盤點）。
- `TwitterMediaHarvest/` 內部 Chrome 擴充業務原始碼（除授權與建置設定外）。
- 目標正式環境之 PostgreSQL 實際運行狀態、Cloudflare Worker 線上環境與真實外站反爬變化。

---

## 11. 尚未執行的測試與原因

| 測試／檢查項目 | 未執行原因（Phase 0 規範限制） |
| --- | --- |
| `django_backend` 完整 `pytest tests/ -v` | Phase 0 僅做靜態調查與報告交付，禁止執行全量測試與啟動外部依賴 |
| `test_translator*.py` 實機 Ollama 翻譯測試 | 依賴本機運行中 Ollama 與模型載入，屬耗時 AI 推論範疇 |
| `NASSAV_EXTERNAL_TESTS=1` / `BROWSER_FETCH_EXTERNAL=1` | 會對外部站點發送真實網路請求與抓取 |
| AI 字幕完整影片 ASR + 翻譯效能基準測試 | 禁止於本階段啟動耗時的完整影片處理與 GPU 推論 |
| `docker compose build`（含 `vue_frontend/Dockerfile`） | 禁止執行大型容器建置與安裝依賴 |
| `desktop` 完整 `dist:win` NSIS 打包 | 屬大型建置產物生成，超出 Phase 0 範圍 |

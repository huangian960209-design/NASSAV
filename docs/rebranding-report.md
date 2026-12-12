# Nyxia 全系統品牌重塑遷移交付報告

本報告記錄將本專案從 **NASSAV** 進行全系統品牌重塑與安全遷移為 **Nyxia**（Rebranding Migration）的完整執行結果、相容性保護與驗證紀錄。

## 1. 修改檔案清單

- **中央品牌與盤點文件**：
  - `docs/rebranding-audit.md`（第一階段唯讀盤點報告）
  - `docs/rebranding-report.md`（本交付報告）
  - `vue_frontend/src/config/brand.js`
  - `desktop/src/main/brand.ts`
  - `django_backend/django_project/brand.py`
- **前端（`vue_frontend/`）**：
  - `vue_frontend/index.html`、`vue_frontend/package.json`、`vue_frontend/vite.config.js`
  - `vue_frontend/public/manifest.webmanifest`、`vue_frontend/insights-addon/remote.html`
  - `vue_frontend/src/App.vue`、`vue_frontend/src/components/Navbar.vue`、`vue_frontend/src/views/LoginView.vue`
  - `vue_frontend/src/components/PwaStatus.vue`、`vue_frontend/src/components/QrCodeDialog.vue`、`vue_frontend/src/components/RemoteAccess.vue`
  - `vue_frontend/src/components/settings/BookmarkletPanel.vue`、`DesktopWindowSettingsPanel.vue`、`ExtensionDownloadPanel.vue`、`StorageDataPanel.vue`
  - `vue_frontend/src/views/InsightsView.vue`、`vue_frontend/src/views/XVideosView.vue`
- **桌面端（`desktop/`）**：
  - `desktop/package.json`、`desktop/src/renderer/splash.html`
  - `desktop/src/main/main.ts`、`runtime-config.ts`、`native-stack-manager.ts`、`service-manager.ts`、`local-gateway.ts`
  - `desktop/scripts/brand-text-adapter.mjs`、`install-insights-addon.mjs`、`apply-exe-icon.mjs`、`stage-native-runtime.mjs`
- **後端（`django_backend/`）**：
  - `django_backend/pyproject.toml`、`django_project/settings.py`、`django_project/dev_commands.py`、`django_project/mcp_server.py`
  - `django_backend/nassav/apps.py`、`access.py`、`photo_library.py`、`storage_paths.py`、`storage_locations.py`、`xvideo/watch.py`
  - `django_backend/nassav/subtitles/engine.py`、`asr_backend.py`、`model_runtime.py`、`runner.py`
  - `django_backend/tests/test_brand_env_compat.py`、`tests/test_mcp_library.py`、`tests/test_photo_library.py`
- **編排、遠端、擴充功能、腳本與文件**：
  - `compose.yaml`、`.env.example`、`remote-access/package.json`
  - `TwitterMediaHarvest/src/manifest.json`、`src/pages/directory-download.html`、`src/pages/index.html`
  - `scripts/dev-local.ps1`、`scripts/start-nyxia.bat`
  - `README.md`、`README.en.md`、`CHANGELOG.md`

## 2. 舊品牌與新品牌名稱對照

| 項目 | 舊名稱 | 新名稱 |
| --- | --- | --- |
| 正式品牌名稱 | NASSAV | Nyxia |
| 英文標語 | Your media. Your library. Your control. | Your Private Media Universe |
| 中文定位 | 私人影音資源管理系統 | 私人媒體管理平台 |
| 前端套件名稱 | `nassav-frontend` | `nyxia-web` |
| 遠端存取套件名稱 | `nassav-remote-access` | `nyxia-connect` |
| 桌面端顯示與安裝包 | `NASSAV` / `NASSAV-Setup-${version}.exe` | `Nyxia` / `Nyxia-Setup-${version}.exe` |
| Docker Compose 專案與映像 | `nassav` / `nassav-backend` / `nassav-frontend` | `nyxia` / `nyxia-backend` / `nyxia-frontend` |
| 環境變數前綴 | `NASSAV_*` | `NYXIA_*`（保留 `NASSAV_*` fallback） |
| 擴充功能顯示名稱 | `NASSAV : X 下載器` | `Nyxia : X 下載器` |
| 年度回顧匯出 | `NASSAV · YYYY Wrapped` | `Nyxia Replay · YYYY` |

## 3. 已更新的品牌位置

- **網站與 PWA**：瀏覽器分頁標題、`apple-mobile-web-app-title`、PWA Manifest 顯示名稱與說明、啟動/連線中畫面、登入頁面（`Welcome to Nyxia`）、側邊欄品牌字樣、安裝與更新提示、QR Code 彈窗、遠端存取頁首、書籤小工具、桌面視窗設定、儲存範例路徑、X 影片頁與年度回顧卡片/匯出檔名。
- **保留版側邊欄宿主**：透過 `desktop/scripts/brand-text-adapter.mjs` 在 `install-insights-addon.mjs` 建置階段替換 AST 中使用者可見的 `NASSAV` 字串常值，並更新宿主 `index.html` 標題。
- **桌面端**：Windows 應用程式顯示名稱（`productName: "Nyxia"`）、啟動中心（`splash.html`）、資料夾選擇對話框、系統匣 Tooltip 與選單、服務啟動進度與錯誤提示。
- **後端**：OpenAPI `TITLE` / `DESCRIPTION`、日誌格式前綴 `[Nyxia]`、Django Admin `verbose_name`（`Nyxia Backend`）、Session/MCP `WWW-Authenticate` realm、MCP Server 名稱（`Nyxia Library`）與 `nyxia-*` CLI 指令別名。

## 4. 刻意保留的舊識別及原因

- **預設管理員帳號 `nassav`**：依使用者確認保留 `NYXIA_OPERATOR_USERNAME` / `NASSAV_OPERATOR_USERNAME` 預設值為 `"nassav"`，避免既有管理員無法登入。
- **Electron `appId`、`userData` 與執行期目錄**：保留 `appId: "io.nassav.desktop"`，並在 `desktop/src/main/main.ts` 明確固定 `userData` 至 `%APPDATA%\NASSAV`，保留 `%LOCALAPPDATA%\NASSAV` 執行期目錄，確保既有桌面版使用者無痛升級且不遺失資料庫、設定、Cookie 與遠端配對狀態。
- **Django App 與資料庫識別**：保留 `INSTALLED_APPS` 中的 `"nassav"`、`nassav_*` 資料表、Migrations、Celery task 路徑、Redis `KEY_PREFIX = "nassav"` 與 `DB_NAME=nassav` / `DB_USER=nassav`。
- **API / WebSocket 路由**：保留 `/nassav/api/*`、`/nassav/ws/tasks/` 與 `/nassav/desktop/import/saved-playback-queues.json`。
- **瀏覽器儲存與內部事件**：保留 `localStorage`（`nassav-*` / `nassav:*` / `nassav.*`）、`sessionStorage`（`nassav-agent-token`）、`IndexedDB`（`nassav-remote`）、`CacheStorage`（`nassav-shell-*`）、`window.nassavDesktop`、WebRTC `nassav-api` 與 `nassav:*` 事件。
- **Cloudflare Worker 設定**：依使用者確認，保留 `remote-access/cloud/wrangler.jsonc` 不動。
- **開源授權與來源聲明**：完整保留 `LICENSE`（MIT）與 `TwitterMediaHarvest/`（MPL-2.0）原作者與上游出處。

## 5. 向下相容機制

- **後端環境變數相容**：`django_backend/django_project/brand.py` 提供 `env_get(primary_key, legacy_key, default)`，全面支援 `NYXIA_*` 優先讀取、`NASSAV_*` 自動 fallback。
- **Docker Compose 與 Vite 相容**：`compose.yaml` 使用 `${NYXIA_...:-${NASSAV_...:-default}}`；`vue_frontend/vite.config.js` 與 `desktop/scripts/stage-native-runtime.mjs`、`native-stack-manager.ts`、`runtime-config.ts` 皆支援 `NYXIA_*` 優先、`NASSAV_*` fallback。
- **CLI 與啟動腳本相容**：`pyproject.toml` 同時保留 `nassav-*` 與新增 `nyxia-*` 指令；`scripts/` 同時保留 `start-nassav.bat` 與新增 `start-nyxia.bat`。

## 6. 資料完整性驗證結果

遷移前已備份 `deploy-data/db/db.sqlite3` 至工作區外暫存路徑，遷移前後以只讀腳本比對核心資料表筆數如下：

- `nassav_avresource`：1057 → 1057（一致）
- `nassav_actor`：457 → 457（一致）
- `nassav_photo`：323 → 323（一致）
- `nassav_xvideo`：214 → 214（一致）
- `nassav_resource_collection`：2 → 2（一致）
- `nassav_resource_collection_item`：11 → 11（一致）
- `nassav_subtitlejob`：17 → 17（一致）
- `nassav_analyticsevent`：21829 → 21852 / `nassav_watchsession`：529 → 530（本機執行中實例自然新增，無遺失或重置）

## 7. 測試結果與未完成項目

- **`vue_frontend`**：`eslint .` 通過（0 errors）；`node --test tests/*.test.js` **309/309 通過**；`current-frontend.mjs build` 與 `assertCompleteFrontend` 守衛通過。
- **`django_backend`**：全套 `pytest tests/ -q` 跑出 759 passed, 8 failed, 23 skipped；修正 `test_mcp_library.py` 與 `test_photo_library.py` 後，針對修正與影響範圍（`test_mcp_library.py`、`test_photo_library.py`、`test_storage_stats.py`、`test_brand_env_compat.py`）重跑 **49/49 通過**。`test_subtitle_model_runtime.py::test_private_catalog_only_links_verified_blobs_and_copies_manifest` 因 Windows 沙箱對 Temp 目錄建立硬連結（`os.link`）權限限制出現 `WinError 5`。
- **`desktop`**：`eslint .`、`typecheck`、`build` 與 `sync:frontend` 全數通過；單元測試在排除沙箱限制項目後 **16/17 通過**（`runtime-config.test.ts` 的 symlink 測試遇 Windows 沙箱 `EPERM`，`process-supervisor.test.ts` 的隱藏行程樹測試在沙箱中掛起）。
- **`remote-access`**：`node --test tests/*.test.mjs` **28/29 通過**（`desktop-publish.test.mjs` 的 symlink 測試同樣遇 Windows 沙箱 `EPERM`）。
- **編譯與 `pre-commit`**：`django_backend` `python -m compileall` 通過；本環境未安裝 `pre-commit` 執行檔，故未能執行 `pre-commit run -a`。

## 8. 已知風險

- `vue_frontend/public/brand-mark.png`、`favicon.*` 與 `desktop/build/icon.*` 目前仍沿用既有圖示檔案（已於 `brand.js` 標記待替換）。
- Windows 沙箱內對 Temp 目錄建立符號連結／硬連結與隱藏行程樹測試受環境權限限制，建議於本機一般終端再執行一次 `desktop` 與 `remote-access` 測試做最終確認。

## 9. 還原操作步驟

1. **Git 還原至遷移前基準點**（`main` 分支 commit `fa099b00ae8a57092a3442e361e7b21dbeb2b553`）：
   - `git checkout main`
   - `git branch -D feat/nyxia-rebranding`（如需捨棄遷移分支）
2. **資料庫還原（僅在異常時需要）**：
   - 停止所有 API、Worker 與桌面程式後，將遷移前備份 `C:\Users\huang\.gemini\antigravity\brain\b9098d7b-624f-4d63-bc34-e8b9bd3c5a74\scratch\db.sqlite3.pre-rebrand.bak` 複製回 `deploy-data/db/db.sqlite3`。

## 10. 待使用者後續確認事項

1. 提供正式的 **Nyxia** Logo、Favicon 與桌面 `.ico` 圖示檔案以替換現有佔位資源。
2. 確認 Cloudflare Worker 線實際部署名稱（`nassav-remote-signal` 或 `nyxia-remote-signal`）後決定是否調整 `remote-access/cloud/wrangler.jsonc`。
3. 確認是否要將 `feat/nyxia-rebranding` 分支合併回 `main`。

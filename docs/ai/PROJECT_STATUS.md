# 專案進度、已知問題與待辦狀態

本文件記錄專案當前開發進度、未提交工作樹狀態、已知風險與尚未確認項目；架構與模組入口見 [ARCHITECTURE.md](ARCHITECTURE.md)、[PROJECT_MAP.md](PROJECT_MAP.md) 與 [FEATURES.md](FEATURES.md)。

## 1. 版本與 Git 狀態

- **遠端倉庫**：`origin` → `https://github.com/huangian960209-design/NASSAV.git`（獨立開源專案，全新 `main` 分支歷史；舊上游歷史保留於本機備份分支 `archive/upstream-v2.4.0`）。
- **當前基線**：已完成 8 筆按子系統分類的初始提交，涵蓋根目錄設定、文件與 AI 索引、Django 後端核心、本機 AI 字幕管線、Vue 3 前端與桌面宿主增量模組、Electron Windows 桌面版、遠端存取服務與 `TwitterMediaHarvest/` 擴充功能原始碼。
- **已忽略項目**：`tmp/`、`dist/`、`/*.log`、`nassav-media-harvest-chrome/`、`remote-access/node_modules/`、`desktop/release-*/`、`TwitterMediaHarvest/.yarn/`、`vue_frontend/public/extensions/`、`vue_frontend/public/font/NotoSansCJKtc-VF.otf`。

## 2. 尚未完成的目標環境驗收與遷移

以下項目已在文件中明確標記為未完成，不可假設已切換或通過正式環境驗收：

- **PostgreSQL 正式切換**：開發庫資料已匯入，但業務回歸、備份恢復驗收與正式停寫切換尚未完成；預設本機與 Compose 仍使用 SQLite（見 `django_backend/doc/postgresql-migration-plan.md`、`docs/project-quality.md`）。
- **Byparr 正式環境驗收**：本機開發已切換並通過少量樣本測試，但 P4/P5 門檻（多來源樣本率、P95、並發量測、回滾演練與 24 小時觀察）尚未完成（見 `django_backend/doc/byparr-rollout-validation.md`）。
- **目標環境整合驗收**：HTTPS/WSS 反向代理、真實外站刮削與下載、Ollama 聯通、長期穩定運行與備份恢復需於目標環境逐項驗收（見 `docs/project-quality.md`）。

## 3. 已知技術風險與邊界

- **唯一正式前端已鎖定為保留版側邊欄宿主 + 增量模組**：`vue_frontend/` 預設 `dev / build / preview` 由 `vue_frontend/scripts/current-frontend.mjs` 驅動，整合 `home-feed/`、`photo-library/`、`insights-addon/` 與 `desktop/scripts/*-adapter.mjs`，並由 `desktop/scripts/frontend-replacement-guard.mjs`（`assertCompleteFrontend`）阻擋切回舊 `src/App.vue` 或缺少首頁／照片庫的產物。
- **SQLite 單寫入邊界**：本機開發、Docker Compose 與 Electron 桌面版不可同時寫入同一份 SQLite 資料庫。
- **前後端與桌面打包同步**：修改原始碼後需透過 `desktop/` 的 `sync:frontend` / `sync:backend` 同步至桌面執行期。
- **測試覆蓋邊界**：
  - `pre-commit run -a` 預設不包含完整後端 `pytest` 或 `desktop/` 檢查，需按修改範圍補跑。
  - `vue_frontend` 的 `pnpm run test` 只執行 `tests/*.test.js`，不包含 `tests/focus-training.test.ts`（可用 `tsx --test` 單獨執行）。
  - 既有翻譯測試依賴本機 Ollama 服務（未啟動時會失敗）；線上外站抓取測試預設關閉。

## 4. 尚未確認項目

- 宿主机實際運行中資料庫（`django_backend/db.sqlite3` 與 `deploy-data/db/db.sqlite3`）與桌面版資料目錄的對應狀態。

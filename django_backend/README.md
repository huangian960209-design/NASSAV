# NASSAV Django 後端

Django API、Celery 非同步任務、Channels WebSocket、本機 AI 字幕引擎與可選唯讀 MCP 後端。本文件提供**本機開發入口**；全棧容器部署見 [Compose 部署說明](doc/compose-deployment.md)，介面與權限規則見 [介面文件](doc/interface.md)。

## 快速開始

需要 Python `3.12+`、`uv` 與 Redis。於 `django_backend/` 目錄執行：

```bash
uv sync
cp config/template-config.yaml config/config.yaml
# 編輯 config/config.yaml 中的 Proxy、Source、Translator 等設定
uv run python manage.py migrate
# 可選：亦可在首次開啟前端網頁／桌面軟體時直接於介面內自由設定管理員帳號與密碼
uv run python manage.py createsuperuser
```

- 支援於首次開啟軟體時在介面上自由設定管理員帳號與密碼（不限於 `nassav`）；亦可使用 `createsuperuser` 或 `NASSAV_OPERATOR_USERNAME` 沿用既有帳號。
- 業務 API 採用單一使用者 Django Session 與 CSRF 保護，任務 WebSocket 校驗登入狀態與 Origin；設定來源與啟動驗證見 [啟動設定契約](doc/configuration-contract.md)。
- 下載任務需要 `tools/N_m3u8DL-RE`（請使用對應平台版本並給予執行權限）；容器建置會依 [Compose 部署說明](doc/compose-deployment.md) 自動下載並校驗 SHA-256。

先啟動 Redis，再於獨立終端分別啟動 API 與三個 Worker：

```bash
uv run nassav-api
uv run nassav-worker-default
uv run nassav-worker-scrape
uv run nassav-worker-download
# 需要定時任務時，全系統僅執行一個排程器
uv run nassav-beat
```

- API 預設監聽 `127.0.0.1:9790`。預設 Worker 不消費 `scrape` 與 `download` 佇列；三個 Worker 的並發與預取皆為 1。
- 若 Compose 或 Electron 桌面版已在執行，**不可同時啟動本機服務寫入同一份 SQLite**。
- Linux 宿主机 `systemd` 範例見 [宿主机行程管理](doc/host-processes.md)；Windows 一鍵本機開發見 [Windows 本機開發指南](../docs/local-dev-windows.md)；前端開發代理設定見 [前端 README](../vue_frontend/README.md)。

## 資料庫與部署狀態

- 本機與基礎 Compose 預設使用 **SQLite**（WAL 模式）；**PostgreSQL** 為顯式啟用的外部資料庫模式。
- 開發 PostgreSQL 資料庫已完成資料匯入，但業務回歸、備份恢復驗收與正式切換尚未完成。連線、Schema、備份與還原見 [資料庫說明](doc/database.md)，正式遷移步驟見 [PostgreSQL 遷移計畫](doc/postgresql-migration-plan.md)。

## 可選元件與開發檢查

- **唯讀 MCP 服務**：安裝、啟動、專用 Bearer Token 與外部串接見 [MCP 影片庫串接](doc/mcp-connector.md)。
- **本機 AI 字幕引擎（Windows）**：環境安裝、Whisper CUDA 設定與翻譯快取見 [本機 AI 字幕](doc/subtitles.md)。

```bash
uv run python manage.py check
uv run pytest tests/ -v
```

提交前請於倉庫根目錄執行 `pre-commit run -a`。涉及外部 Ollama 的舊翻譯整合測試需本機啟動 Ollama；線上外站抓取測試預設關閉，詳見 [測試套件總覽](tests/README.md)。

## 詳細文件

- **介面、資料與設定**：[介面與 WebSocket](doc/interface.md) · [資料庫與備份](doc/database.md) · [啟動設定契約](doc/configuration-contract.md) · [代理路由](doc/proxy-routing.md) · [業務模組邊界](doc/p5-domain-boundaries.md)
- **功能設計**：[推薦系統](doc/recommendation.md) · [本機 AI 字幕](doc/subtitles.md) · [觀看洞察與年度回顧](doc/video-insights.md) · [MCP 影片庫串接](doc/mcp-connector.md)
- **部署與維運**：[Compose 部署與 PostgreSQL](doc/compose-deployment.md) · [宿主机行程管理](doc/host-processes.md) · [PostgreSQL 遷移計畫](doc/postgresql-migration-plan.md) · [Byparr 驗收紀錄](doc/byparr-rollout-validation.md)
- **腳本、除錯與測試**：[可執行腳本清單](doc/script-inventory.md) · [腳本用法說明](scripts/README.md) · [除錯與測試端點](doc/debug.md) · [測試套件總覽](tests/README.md)

## License

MIT License（詳見根目錄 [LICENSE](../LICENSE)）。

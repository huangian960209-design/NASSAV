# 專案品質與運行邊界

本文說明當前應用的存取控制、設定契約、非同步任務與模組邊界；部署操作以 [全棧 Compose 部署說明](../django_backend/doc/compose-deployment.md) 與 [Windows 免 Docker 桌面版](desktop-windows.md) 為準。

## 存取與會話邊界

- 業務 API 使用單一使用者 Django Session；瀏覽器寫入請求須攜帶 CSRF 令牌。
- 任務 WebSocket 在加入廣播群組前校驗登入 Session 與 Origin；前端於會話過期後停止重連。
- 健康探針僅供內部就緒檢查。經反向代理遠端存取時，頁面、API 與 WebSocket 須保持同源，使用 HTTPS/WSS，並依部署說明設定可信 Host、CSRF 來源與安全 Cookie。
- 若使用可選的 WebRTC 遠端存取子系統（`remote-access/`），裝置配對與 Django 登入分離、每裝置使用獨立 Cookie Jar，不改變原後端 CORS／CSRF 邊界，詳見 [遠端存取架構](remote-access.md)。
- 端點權限規則見 [介面文件](../django_backend/doc/interface.md)。

## 資料庫、設定與非同步任務

- 本機開發、桌面版與基礎 Compose 預設使用 **SQLite**（WAL 模式）；僅在顯式加上 `compose.postgres.yaml` 並掛載密碼 secret 時才啟用外部 PostgreSQL。
- 所有後端行程（API、Worker、Beat）必須連線同一資料庫；設定矛盾、缺鍵或無效憑證於啟動時直接失敗，不靜默回退至 SQLite。本機開發、Compose 與 Electron 桌面版**不可同時寫入同一份 SQLite**。
- 設定來源與覆蓋優先順序見 [啟動設定契約](../django_backend/doc/configuration-contract.md)，資料庫與備份行為見 [資料庫文件](../django_backend/doc/database.md)。
- Celery 使用 `default`、`scrape`、`download` 三個獨立 Worker；Beat 全系統僅執行單一實例。新增與重新整理資源任務回傳入隊狀態，前端結合 WebSocket、狀態快照與斷線輪詢確認終態。模組職責見 [業務邊界說明](../django_backend/doc/p5-domain-boundaries.md)。

## 驗證與驗收邊界

- SQLite 與 PostgreSQL 兩種 Compose 模式已於隔離資料目錄驗證設定、遷移、API、三個佇列與 Beat；前端會話、任務恢復、WebSocket 代理與重連皆有自動化測試，但僅代表隔離環境行為。
- 目標環境的 HTTPS/WSS、真實外站刮削與下載、Ollama 聯通、遠端存取跨網 NAT/TURN、長期穩定運行與備份還原仍須於實際部署環境逐項驗收。
- PostgreSQL 開發庫已完成資料匯入，但業務回歸、備份還原驗收與正式切換尚未完成；後續步驟見 [PostgreSQL 遷移計畫](../django_backend/doc/postgresql-migration-plan.md)。
- Byparr 本機開發已切換並通過少量樣本，正式環境 P4/P5 驗收與回滾演練尚未完成，見 [Byparr 驗收紀錄](../django_backend/doc/byparr-rollout-validation.md)。

## 倉庫運行入口範圍

歷史參考程式碼目錄（`origin_project/`）已移除。目前倉庫的正式執行與建置入口涵蓋：根目錄 Compose 編排、`django_backend/`、`vue_frontend/`、`desktop/`（Electron Windows 桌面版）、`remote-access/`（WebRTC 遠端存取）與 `TwitterMediaHarvest/`（瀏覽器擴充功能原始碼）。

# NASSAV 技術文件索引

本頁依角色（一般使用者、部署與維運者、開發者與 AI 協作）分類整理全站技術文件。

---

## 1. 專案總覽與子專案入口

| 文件 | 說明 |
| --- | --- |
| [首頁（繁體中文）](../README.md) · [English](../README.en.md) | 產品簡介、核心亮點、介面展示與快速上手 |
| [版本變更紀錄（CHANGELOG）](../CHANGELOG.md) | 從 `v1.0.0` 至 `v3.0-dev` 的完整演進紀錄 |
| [開發計畫與狀態（ROADMAP）](../ROADMAP.md) | 各模組實作、本機驗證與正式驗收進度總表 |
| [後端開發說明](../django_backend/README.md) | Django + Celery + Channels 本機開發、指令與測試入口 |
| [前端開發說明](../vue_frontend/README.md) | Vue 3 + Vite 新版側邊欄入口、介面預覽與開發代理 |
| [遠端存取說明](../remote-access/README.md) | WebRTC P2P Agent、Cloudflare Worker 信令與 PWA 部署 |
| [Media Harvest 擴充功能](../TwitterMediaHarvest/README.md) | X（Twitter）媒體下載擴充功能原始碼說明（MPL-2.0） |

---

## 2. 一般使用者指南

| 文件 | 說明 |
| --- | --- |
| [Windows 免 Docker 桌面版](desktop-windows.md) | 安裝、首次啟動精靈、6 階段啟動畫面、區域網路與既有資料匯入 |
| [桌面遠端存取使用指南](remote-access-user-guide.md) | 系統設定八步精靈、背景常駐選項、安全儲存與裝置配對操作 |
| [Media Harvest 本機套件下載](media-harvest-download.md) | Chrome／Edge 擴充功能打包、本機資料夾下載與推文側車 HTML 匯出 |
| [本機 AI 字幕引擎](../django_backend/doc/subtitles.md) | Windows 引擎安裝、Whisper CUDA、Ollama `hy-mt3` 翻譯與字幕切換 |
| [字幕管理中心 UI](subtitle-center.md) | 字幕面板操作、人物詞庫、角色著色、合併與候選排除規則 |
| [首頁影片資訊流](home-feed.md) | 新版首頁寬版資訊流、篩選分頁與快速操作卡片 |
| [照片庫](photo-library.md) | 獨立照片索引、收藏、相簿與側邊欄切換入口 |
| [觀看洞察與年度回顧](../django_backend/doc/video-insights.md) | 有效播放計時語義、片段熱度、年度 Wrapped 與隱私觀看設定 |
| [MCP 影片庫串接](../django_backend/doc/mcp-connector.md) | 啟動唯讀 MCP 服務並以 Bearer Token 連接外部 AI 客戶端 |

---

## 3. 部署與維運指南

| 文件 | 說明 |
| --- | --- |
| [全棧 Docker Compose 部署](../django_backend/doc/compose-deployment.md) | SQLite／PostgreSQL Compose 編排、Ollama／GPU Profile 與反向代理要求 |
| [Windows 本機開發（免 Docker）](local-dev-windows.md) | `scripts/dev-local.ps1` 一鍵啟動、Byparr／Ollama 準備與硬連結容量統計 |
| [宿主机行程管理](../django_backend/doc/host-processes.md) | Linux `systemd` 執行 API、三個 Celery Worker 與單一 Beat 範例 |
| [PWA 部署與驗證](pwa.md) | Service Worker 外殼快取策略、私有 HTTPS 要求與 iOS／Android 安裝 |
| [啟動設定契約](../django_backend/doc/configuration-contract.md) | `config.yaml`、`.env` 與環境變數優先順序及啟動驗證規則 |
| [代理路由設定](../django_backend/doc/proxy-routing.md) | 頁面抓取、Byparr 瀏覽器出口與 `N_m3u8DL-RE` 下載代理分流規則 |
| [資料庫與備份說明](../django_backend/doc/database.md) | 資料表 Schema、SQLite／PostgreSQL 切換、自動備份與空庫還原 |
| [專案品質與運行邊界](project-quality.md) | 單一使用者認證、CSRF／Origin 邊界、SQLite 鎖定注意與驗收範圍 |

---

## 4. 開發者架構、介面與工具

| 文件 | 說明 |
| --- | --- |
| [後端介面與 WebSocket](../django_backend/doc/interface.md) | REST API 端點規格、登入驗證與即時任務 WebSocket 事件 |
| [業務模組邊界](../django_backend/doc/p5-domain-boundaries.md) | 資源刮削、下載與推薦三大領域的職責邊界與相容約束 |
| [推薦系統設計](../django_backend/doc/recommendation.md) | 推薦器／策略分層、本地偏好召回、回饋學習、封面快取與屏蔽清單 |
| [新版桌面前端整合](desktop-insights.md) | 新版側邊欄宿主架構、AST 適配與增量更新安裝流程 |
| [遠端存取架構與進度](remote-access.md) | WebRTC DataChannel、P-256 簽章、權限邊界與 2 MiB Range 播放設計 |
| [遠端存取 UI 與樣式排查](remote-access-ui.md) | 遠端設定六分頁對照、樣式隔離與更新驗證要點 |
| [後端測試套件總覽](../django_backend/tests/README.md) | pytest 執行方式、外站測試開關與各模組測試分類 |
| [維護腳本用法說明](../django_backend/scripts/README.md) | 批次翻譯、元資料補齊、頭像修復與基準腳本參數說明 |
| [可執行腳本清單](../django_backend/doc/script-inventory.md) | 活動腳本、Django 管理命令、測試腳本與已退役入口盤點 |
| [除錯與測試端點](../django_backend/doc/debug.md) | 開發除錯 API、來源診斷案例與問題排查紀錄 |

---

## 5. 遷移計畫與階段驗收紀錄

| 文件 | 說明 |
| --- | --- |
| [PostgreSQL 遷移計畫](../django_backend/doc/postgresql-migration-plan.md) | SQLite 轉外部 PostgreSQL 的階段演練、核對與停寫切換計畫 |
| [Byparr 驗收與回滾紀錄](../django_backend/doc/byparr-rollout-validation.md) | 本機切換結果與 P4/P5 待補門檻（另見 [遷移計畫](../django_backend/doc/byparr-migration-plan.md) · [試跑紀錄](../django_backend/doc/byparr-trial-results.md) · [Cloudflare 替代調研](../django_backend/doc/cloudflare-alternatives.md)） |
| [非同步刮削計畫與驗證](../django_backend/doc/async-scraping-compose-plan.md) | 非同步刮削與進度通道規劃（[P1](../django_backend/doc/async-scraping-p1-validation.md) · [P2](../django_backend/doc/async-scraping-p2-validation.md) · [P3](../django_backend/doc/async-scraping-p3-channel-evaluation.md) · [P4](../django_backend/doc/async-scraping-p4-validation.md)） |
| [本機 AI 字幕階段報告](../django_backend/doc/subtitle-cuda-report.md) | Whisper CUDA 驗收紀錄（另見 [Phase 1/2 診斷](../django_backend/doc/subtitle-phase12-report.md) · [Phase 4A 模型生命週期](../django_backend/doc/subtitle-phase4a-report.md) · [Phase 4B/4C 時間證據與斷點](../django_backend/doc/subtitle-phase4bc-report.md) · [Phase 5 翻譯效能](../django_backend/doc/subtitle-phase5-report.md)） |

---

## 6. AI 協作規範與開發索引

| 文件 | 說明 |
| --- | --- |
| [倉庫級開發規範（AGENTS.md）](../AGENTS.md) | 跨 AI Agent 共用開發、UI 設計系統、驗證與提交規範（另見 [後端規範](../django_backend/AGENT.md) · [前端規範](../vue_frontend/AGENT.md) · [擴充功能規範](../TwitterMediaHarvest/AGENTS.md)） |
| [AI 開發索引入口](ai/README.md) | 按需定位索引：[目錄地圖](ai/PROJECT_MAP.md) · [架構邊界](ai/ARCHITECTURE.md) · [功能定位](ai/FEATURES.md) · [UI 定位](ai/UI_MAP.md) · [驗證指令](ai/COMMANDS.md) · [專案狀態](ai/PROJECT_STATUS.md) · [搜尋規則](ai/SEARCH.md) |

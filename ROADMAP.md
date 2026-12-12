# Roadmap 與開發進度

本文件區分「已實作／已可用」、「本機可驗證／正式環境待驗收」與「開發中／後續規劃」，避免將程式完成、隔離測試與正式環境驗收混為一談。

---

## 功能狀態總覽

| 模組／能力 | 當前狀態 | 說明與參考文件 |
| --- | --- | --- |
| 核心媒體管理、刮削、下載與推薦 | **已實作** | 單一使用者 Session + CSRF + WebSocket 保護；詳見 [專案品質與邊界](docs/project-quality.md) |
| Windows 免 Docker 桌面版（Electron） | **已可用** | 內建 Redis、Byparr、Django、Celery、FFmpeg 與下載器；詳見 [桌面版說明](docs/desktop-windows.md) |
| Docker Compose 全棧部署（SQLite） | **已實作** | 支援三佇列 Worker、唯一 Beat 與選配 Ollama/GPU；詳見 [Compose 部署](django_backend/doc/compose-deployment.md) |
| 本機 AI 字幕引擎（Windows） | **已可用** | Whisper CUDA、斷點恢復、`hy-mt3` 翻譯、智慧斷句與人物詞庫；詳見 [本機 AI 字幕](django_backend/doc/subtitles.md) |
| 觀看洞察與年度回顧（Wrapped） | **已實作** | 本機規則計算，無需外部 AI 或 API Key；詳見 [觀看洞察設計](django_backend/doc/video-insights.md) |
| 首頁資訊流、照片庫與 X 影片庫 | **已實作** | 已整合至新版側邊欄宿主與 Media Harvest 擴充套件；詳見 [UI 定位](docs/ai/UI_MAP.md) |
| 唯讀 MCP 影片庫介面 | **已實作** | 獨立 Streamable HTTP 行程與 Bearer Token 認證；詳見 [MCP 串接](django_backend/doc/mcp-connector.md) |
| PWA 離線外殼與行動端介面 | **本機已驗證** | 實機 iOS/Android 私有 HTTPS 安裝與長播待驗收；詳見 [PWA 部署](docs/pwa.md) |
| WebRTC P2P 遠端存取 | **正式環境待驗收** | 程式、桌面八步精靈與本機測試已完成；跨網 NAT、TURN 與實機長播待部署後驗收，見 [遠端存取](docs/remote-access.md) |
| PostgreSQL 正式切換 | **開發中** | 開發庫資料已匯入，業務回歸、備份還原演練與正式停寫切換尚未完成；見 [遷移計畫](django_backend/doc/postgresql-migration-plan.md) |
| Byparr 正式環境驗收 | **本機已切換** | P4/P5 多來源樣本率、並發量測、回滾演練與 24 小時觀察待完成；見 [驗收紀錄](django_backend/doc/byparr-rollout-validation.md) |
| AI 字幕完整品質驗收 | **待完成** | 各階段實驗與斷點機制已完成，跨長片人工準確率與品質基準持續累積；見 [Phase 5 報告](django_backend/doc/subtitle-phase5-report.md) |

---

## 近期重點（v3.0 正式版前）

1. **自動化測試綠燈基線**：確認後端完整 `pytest`、前端 `pnpm run check`、`desktop` `check`、`remote-access` 測試與 `pre-commit run -a` 在目前主線穩定通過。
2. **唯一正式前端入口鎖定（已完成）**：已由 `vue_frontend/scripts/current-frontend.mjs`（保留版側邊欄宿主 + 首頁資訊流 + 照片庫 + 洞察）與 `assertCompleteFrontend` 守衛鎖定唯一建置與同步路徑。
3. **遠端存取實機驗收**：完成正式 Cloudflare Worker／Pages 部署、跨網 NAT／TURN 實測與行動端長時間串流驗證。
4. **PostgreSQL 與 Byparr 驗收收尾**：完成 PostgreSQL 備份還原演練與 Byparr 正式環境門檻檢查。
5. **首次 GitHub Release 發布**：待桌面版與全系統回歸驗收穩定後，提供正式版本標記與安裝包下載。

---

## 中長期方向

- **AI 字幕擴充**：探索非 Windows 環境支援、更穩定的長片語者分離與詞庫自動輔助。
- **跨平台桌面端與容器體驗**：改善新版前端在乾淨容器／CI 環境的單一原始碼建置流程。
- **媒體整理與探索**：持續強化進階搜尋、跨媒體庫（AV／X 影片／照片）關聯整理與個人化推薦策略。

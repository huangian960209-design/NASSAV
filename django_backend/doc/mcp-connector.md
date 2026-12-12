# MCP 影片庫基礎串接

此版本提供獨立、唯讀的 Streamable HTTP MCP 服務，端點為 `/mcp`。
它讀取與 Django 相同的配置及資料庫，不需 Grok API key，也不呼叫外部 AI。
使用官方 MCP Python SDK 2.x，兼容初始化握手的舊版客戶端及新版協議。
既有 Django API、登入、WebSocket 與桌面打包入口不受影響；MCP 需另行啟動。

## 本機啟動

在 `django_backend/` 執行以下 PowerShell 命令。token 只留在目前行程環境，
不會寫入配置模板或輸出到終端；新開終端時需要重新設定。

```powershell
uv sync --extra mcp --group dev
$env:NASSAV_MCP_TOKEN = uv run --extra mcp python -c "import secrets; print(secrets.token_urlsafe(48))"
uv run --extra mcp uvicorn django_project.mcp_server:create_app --factory --host 127.0.0.1 --port 9791
```

MCP 客戶端使用 `http://127.0.0.1:9791/mcp`，並在每個請求附上
`Authorization: Bearer <NASSAV_MCP_TOKEN 的值>`。請勿把 token 放進 URL。
服務採 JSON 回應、無狀態 HTTP，不需保留 session ID，也不要求黏著工作行程。
未提供或提供錯誤 token，包含僅有 Django session cookie 的請求，均回傳 401。

`NASSAV_MCP_TOKEN` 至少需要 32 個 ASCII 字元且不得包含空白；應使用隨機產生的值。
缺少 token 時啟動失敗。這是專用共享 Bearer token，不是 OAuth 登入服務，
不提供 OAuth discovery、授權碼、refresh token 或自動發證。輪換時替換 token
並重啟 MCP 行程，然後更新所有已授權客戶端；舊 token 隨即失效。
這個 token 只適用此六個唯讀工具，不能用來登入原有業務 API。

## 對外部署與 Grok

本機服務應維持環回監聽；Grok 雲端不能直接使用 `localhost`。
部署前，在同一 MCP 行程環境設定實際公開位址，再啟動服務：

```powershell
$env:NASSAV_MCP_PUBLIC_URL = 'https://your-mcp.example.com/mcp'
```

此值僅增加允許的 Host 與同源 Origin，不會建立 Tunnel、修改 DNS 或自動公開服務。
它必須是 HTTPS `/mcp` URL，不接受帳密、萬用主機、query 或 fragment。
未設定時只允許本機 Host／Origin；外部錯誤 Host 回傳 421，錯誤 Origin 回傳 403。
伺服器客戶端可以省略 Origin，仍必須通過 Bearer 認證。

以 Cloudflare 已認證的 named tunnel 為例，加入專用 ingress 規則：

```yaml
ingress:
  - hostname: your-mcp.example.com
    path: ^/mcp$
    service: http://127.0.0.1:9791
  - service: http_status:404
```

將規則併入既有 tunnel 時，保留其他規則並維持最後一條 fallback。
反向代理須保留公開 Host 與 Authorization header，設定限流及合理逾時；
不要將同一公開入口轉發到 Django API、影片目錄、資料庫或終端。
MCP 行程自身沒有提供影片下載、靜態檔案或任意 API 轉發路由。

在 Grok 的 Connectors 中新增 Custom connector，填入實際 HTTPS `/mcp` URL。
客戶端必須能設定上述 Authorization header。若你的 Grok 帳號介面只支援 OAuth，
不能直接使用本版共享 token，需要另接 OAuth 2.1 身分提供者與 token verifier；
不要改為匿名公開。官方文件未承諾每個帳號都可配置任意 header，
因此本機協議測試通過不等於已完成 Grok 帳號端驗收。

連接後先請它列出工具，再呼叫 `get_library_status` 及
`search_videos(query="已知番号", limit=1)`，確認資料與本機一致。
最後移除 token 驗證匿名請求為 401。停止 MCP 或 Tunnel 即停止雲端存取。
本次開發未建立公開 Tunnel、未傳送正式影片庫資料、未連接 Grok 帳號。

工具呼叫會把搜尋結果、收藏與觀看資料傳給呼叫的 AI 服務；不回傳影片檔案
不代表所有資料都留在本機。請只將專用 token 給你授權的客戶端，
避免在代理日誌中記錄 Authorization header 或請求／回應內容。

參考：[Grok Connectors](https://docs.grok.com/grok/connectors)、
[Grok Tunnel 說明](https://docs.grok.com/grok/connectors/custom-mcp-tunneling)、
[官方 SDK 部署](https://py.sdk.modelcontextprotocol.io/run/deploy/)。

## 工具與資料契約

| 工具 | 參數 | 回傳與限制 |
| --- | --- | --- |
| `search_videos` | `query=""`, `limit=20`, `offset=0`, `favorite=null` | 番号、原始／翻譯／來源標題、演員及分類關鍵字；依番号排序 |
| `get_video_details` | `avid` | 單部影片的明確允許欄位；不存在時為 tool error |
| `get_watch_history` | `since=null`, `limit=20`, `offset=0` | 每部影片最後觀看時間降序，番号作第二排序 |
| `get_watch_statistics` | 無 | 全庫累計數字；實際觀看時長為 null |
| `get_user_preferences` | 無 | 依收藏作品數排序的前 10 位演員／分類 |
| `get_library_status` | 無 | 作品數、本機可用數與記錄的檔案大小合計 |

搜尋與紀錄回傳 `items` 和 `next_offset`；無下一頁時後者為 null。
達到允許的分頁深度時，`next_offset` 也為 null，並以
`pagination_limit_reached=true` 提示改用更精確的搜尋或時間篩選。
`limit` 為 1–50，`offset` 為 0–10000，`query` 最多 200 字，`avid` 為 1–50 字。
`since` 為帶時區的 ISO 8601 時間（最多 40 字），例如 `2026-12-01T00:00:00+08:00`。
超出範圍或格式錯誤為 MCP tool error，不執行查詢。HTTP 請求本體上限為 16 KiB。

影片資料只有 `avid`、`title`、`duration_seconds`、`available_locally`、
`is_favorite`、`rating`、`watched`、`watch_count`、`playback_position_seconds`、
`last_watched_at`、`actors` 及 `genres`。不回傳原始 metadata、使用者備註、
本機路徑、Cookie、播放來源 URL 或影片位元組。一般工具執行錯誤由 SDK 遮蔽內部細節。
所有 HTTP 回應禁止快取；所有工具宣告為唯讀、冪等、非破壞性。

目前資料範圍為 `AVResource`，不含獨立 X 影片庫。關鍵字搜尋不等於向量語意搜尋。
偏好只依明確收藏計算，不推論觀看時長或心理偏好。
`watch_count` 是開始播放次數累計，`last_watched_at` 每部只保留最後一次，
`playback_position_seconds` 是位置，不是實際觀看秒數。
`watched` 可能在播放 120 秒後變成 true，不能解釋成看完。
因此不能精確重建逐次觀看、年度觀看時數或跨年度比較。
大小與本機可用狀態來自資料庫，服務不掃描硬碟確認檔案完整性。

## 開發驗證

```powershell
$env:PYTHONUTF8 = '1'
uv run --extra mcp pytest tests/test_mcp_library.py -v
uv run --extra mcp pytest tests/ -v
```

測試使用隔離資料庫與本機 ASGI HTTP transport，涵蓋 Bearer、Host／Origin、
初始化及工具列舉、六個工具、分頁、資料投影、輸入邊界與請求大小限制。
官方 Client 的 auto／legacy 模式均經完整 HTTP 層驗證；不存取 Grok 或外部網站。
沒有安裝 `mcp` extra 時，此可選模組的測試會略過，驗收時務必加上 `--extra mcp`。

傳輸與工具註冊在 `django_project/mcp_server.py`；資料存取以
`LibraryReader` 抽象及 `DjangoLibraryReader` 實作隔離於 `nassav/mcp_service.py`。
ORM 呼叫使用 `database_sync_to_async`，避免阻塞事件迴圈並清理資料庫連線。
此階段不新增資料表、寫入工具、本地 AI 分析或排程。

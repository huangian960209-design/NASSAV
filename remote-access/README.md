# NASSAV P2P 遠端存取

這是可獨立啟停的遠端存取子系統。預設本機 HTTP 模式保持原狀。
本機 Agent 只監聽 `127.0.0.1`，桌面版透過受限背景 Renderer 提供 WebRTC；
不需要公開 Django 連接埠，也不會把桌面登入 Cookie 分享給手機。

目前已完成可運行的程式與本機驗證，尚未部署至正式 Cloudflare 帳號。
真實 iPhone、跨網路 NAT、TURN 中繼、長時間播放及背景恢復仍須部署後驗收。

## 已實作

- 桌面「系統設定 → 遠端存取」提供八步設定精靈、部署預覽、裝置管理與實際連線診斷。
  操作見 [桌面使用指南](../docs/remote-access-user-guide.md)。背景、自動啟動與故障恢復預設關閉。
- Electron main 管理 Agent／隱藏主機，使用作業系統安全儲存保護密鑰與 Agent 身分。
  部署只允許固定 Wrangler 動作，每次寫入雲端先顯示原生確認。
- Worker + Durable Object 信令：限定來源、角色認證、伺服器決定來源裝置識別、訊息大小與頻率限制。
- 一次性五分鐘邀請、QR Code、電腦端二次確認，以及雙端可比對的裝置金鑰。
- P-256 簽章綁定完整 SDP、房間、連線、nonce、有效期與裝置，抵擋修改信令及重播。
- 裝置獨立的信令憑證、撤銷及本機登入 session；配對完成後仍須登入 Django。
- Axios API adapter、逾時、AbortSignal/CancelToken、二進位回應、分塊、背壓與並行上限。
- 原任務 WebSocket 的受控代理，保留進度通知與 4401/4403 關閉語義。
- Service Worker 代理原生圖片、字幕及影片 URL；影片以 2 MiB Range 分段按需讀取，
  保留 seek、206/416、If-Range 與取消；大型照片使用受控串流，避免完整 Blob 暫存。
- 非本機連線不會偷偷降級到公開站點 HTTP，也不自動重送寫入操作。
  媒體的安全讀取在已確定 DataChannel 關閉時可重連重試一次。

## 1. 準備前端與 Agent

需要 Node.js 22 以上、原有可工作的 Django 後端，以及可構建的新版前端基底。
目前新版側邊欄仍依賴保留的打包基底，參考 [前端整合說明](../docs/desktop-insights.md)。

從倉庫根目錄執行：

```powershell
cd vue_frontend
pnpm install --frozen-lockfile
pnpm run build
cd ../remote-access
corepack pnpm install --frozen-lockfile
```

前端已加入 `qrcode`，重用現有 `QrCodeDialog` 與 `ConfirmDialog`。
Agent 的唯一執行期套件是 `ws`。不安裝或啟動其他 VPN。

## 2. 部署信令 Worker

先在 Cloudflare 帳號建立 HTTPS PWA 站點，確定正式網址。
修改 `cloud/wrangler.jsonc` 的 `ALLOWED_ORIGINS`，保留正式 PWA origin 與本機控制頁
`http://127.0.0.1:9785`；不可設成 `*`。使用其他 Agent 埠時也須同步更新。

在 `remote-access/` 執行以下命令。這些是手動部署步驟，本次未執行雲端發布。

```powershell
# 在本機產生服務端管理密鑰，將結果保存在自己的密鑰管理工具。
node -e "console.log(require('node:crypto').randomBytes(32).toString('base64url'))"
pnpm dlx wrangler secret put ADMIN_TOKEN --config cloud/wrangler.jsonc
pnpm dlx wrangler deploy --config cloud/wrangler.jsonc
```

`ADMIN_TOKEN` 只用於 Agent 註冊房間，不放入 PWA、QR Code 或前端構建變數。
前端只取得單一房間／裝置的有限憑證；DO 儲存憑證雜湊及在線狀態，不儲存影片或 API 回應。
SDP 與 ICE 候選會經過信令服務，可能包含網路位址資訊。

未設定 TURN 時會提供 Cloudflare 公開 STUN，不能保證所有 NAT 都能直連。
需要 TURN 備援時另外設定：

```powershell
pnpm dlx wrangler secret put TURN_KEY_ID --config cloud/wrangler.jsonc
pnpm dlx wrangler secret put TURN_KEY_API_TOKEN --config cloud/wrangler.jsonc
```

服務端以 Cloudflare 的 `generate-ice-servers` API 發出十分鐘短效憑證。
尚未配對的訪客只取得 STUN，已驗證裝置與主機才可取得 TURN，並限制核發頻率。
TURN key 不傳給瀏覽器。參考 [Cloudflare 官方憑證說明](https://developers.cloudflare.com/realtime/turn/generate-credentials/)
與 [STUN/TURN 位址](https://developers.cloudflare.com/realtime/turn/)。
TURN 中繼可能產生流量費用；本次未呼叫正式 TURN 憑證服務。

## 3. 部署 HTTPS PWA

部署完整 `vue_frontend/dist/`，包括 `sw.js`、manifest、安裝圖示及 `insights-addon/`。
可以使用 Cloudflare Pages 的既有專案：

```powershell
pnpm dlx wrangler pages deploy ../vue_frontend/dist --project-name YOUR-PAGES-PROJECT
```

維持站點根路徑 `/`，不要把私人媒體、資料庫、Agent 狀態或真實設定檔放入發布目錄。
不需要為這個公網站點開放 Django CORS 或 CSRF trusted origins；Django 仍由本機 Agent 存取。
原有 Service Worker 不強制搶占使用中的頁面；更新後先關閉全部舊分頁與 PWA，再重新開啟。

## 4. 啟動本機 Agent

在啟動 Agent 的 PowerShell 程序設定環境：

```powershell
$env:NASSAV_SIGNALING_ORIGIN = 'https://YOUR-WORKER.workers.dev'
$env:NASSAV_REMOTE_APP_ORIGIN = 'https://YOUR-PWA.pages.dev'
$env:NASSAV_SIGNALING_ADMIN_TOKEN = '<與 Worker ADMIN_TOKEN 相同的密鑰>'
$env:NASSAV_REMOTE_BACKEND = 'http://127.0.0.1:9790'
node agent/server.mjs
```

兩個公網站址必須是 origin，不能包含子路徑、query、fragment 或登入資訊。
後端只能是 loopback HTTP origin。預設 Agent 埠為 9785，可用 `NASSAV_REMOTE_PORT` 調整。
啟動時只輸出本機管理頁連結，fragment 中的短期控制密鑰不會傳給信令服務。
在這台電腦使用 Chrome/Edge 開啟管理頁，啟用連線，並保持頁面與電腦運行。
以上是獨立開發模式；桌面整合不需要外部 Chrome 分頁，也不會預設自動啟動。
桌面使用安全儲存的設定與加密 Agent 狀態，不與這份獨立模式狀態混用。

環境變數亦接受同名的 `NYXIA_*` 前綴，優先於既有 `NASSAV_*`；舊前綴仍相容。

私鑰、配對公鑰與房間設定保存在 `remote-access/.data/state.json`，已加入 `.gitignore`。
檔案以限制模式建立；Windows 仍繼承所在使用者目錄的 ACL，請保留在自己的受保護工作區。
不要用第二個 Agent 同時讀寫這份狀態。管理頁權杖每次啟動更新。

## 5. 手機配對與使用

1. 電腦管理頁按「啟用連線」及「配對新裝置」。
2. 手機掃 QR Code，以 HTTPS 開啟配對頁，按「連線並驗證裝置」。
3. 比對手機與電腦顯示的完整裝置金鑰，在電腦確認配對。
4. 手機顯示「已連線」後，按「開啟影片庫」，再使用原有帳號登入。
5. 加入主畫面；日後載入同一 PWA origin 會使用 IndexedDB 內的非可匯出裝置私鑰及已配對設定。

配對連結的 fragment 在讀取後從網址移除。私鑰不會放在 QR Code、localStorage 或雲端。
目前支援每個 PWA origin 記住一台主機；要換主機，先在配對頁「移除此電腦」。
房間有效三十天，Agent 會於下次啟用時更新接近到期的房間；更新房間後需要重新掃描配對連結。
主畫面 App 若與一般瀏覽器使用不同儲存空間，需在主畫面 App 內重新配對。

電腦端撤銷裝置會立即中斷本機權限及連線，清除該連線 Cookie、任務 Socket 和照片串流。
若雲端暫時不可達，信令憑證撤銷會持久排隊並每三十秒重試，本機資料權限已立即取消。
已核發 TURN 憑證仍可能存活到十分鐘 TTL 結束；不代表裝置仍可存取影片庫。
停止管理頁的遠端連線或結束 Agent 後，本機模式不受影響。

## 資源與相容性邊界

- 一個主機控制頁最多四條 PeerConnection；任務、頁面與內嵌洞察可能各使用一條。
- 一般 API 請求 body 上限 1 MiB，API 回應上限 8 MiB，每連線最多八個待處理 RPC。
  Service Worker 支援此上限內的二進位／multipart body。大檔上傳、批量檔案傳輸另待實作。
- 影片與原圖走受控分段／串流，不受單一 API 回應 8 MiB 限制，未加入私人媒體離線快取。
- 保留原影片編碼與既有 HTTP 播放行為。沒有新增轉碼、ABR、自動畫質或 MMS 播放器，
  瀏覽器原本不支援的 codec 仍不能直接播放。AirPlay 的接收端無法使用此瀏覽器內部通道。
- 連線中斷後，新請求可以重新建立經簽章驗證的連線；寫入失敗直接回報，不自動重播。
  網路切換後的無縫續播與 iOS 背景存活未宣稱完成，須另行實機驗收。
- 暫不取代既有瀏覽器擴充功能、桌面匯入及 MCP；它們仍使用原本的本機入口。

## 驗證

只針對本次變更與直接相依模組驗證，不執行全倉自動修正：

```powershell
cd remote-access
node --test tests/*.test.mjs
cd ../vue_frontend
node --test tests/remote-transport.test.js tests/api-transport.test.js tests/session.test.js tests/insights-packaged.test.js tests/pwa.test.js tests/websocket.test.js
pnpm run build
```

`tests/browser-fixture.mjs` 是另外的手動瀏覽器煙霧測試，使用假後端、暫存金鑰及
17885/17886/17887 三個 loopback 埠，絕不讀取正式媒體或資料庫。
此次已實際驗證 QR Code、雙端金鑰、電腦確認、WebRTC DataChannel、API session 檢查及撤銷斷線。
它用生產 SignalRoom 處理訊息，但以本機 WebSocket 包裝取代 Cloudflare Upgrade／Hibernation 執行環境，
不能視為 Cloudflare 正式部署驗收。測試環境及暫存配對均已清理。

部署後仍要驗收手機 Wi-Fi/行動網路、強制 TURN、私有網路限制、Safari/PWA 登入與安裝、
影片 seek/長時間播放、照片原圖、上傳限制、前後台恢復、服務重啟與已撤銷裝置。

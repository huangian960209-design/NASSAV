# NASSAV 遠端存取架構與進度

以[原始分享方案](https://chatgpt.com/s/t_6b1406eff23c8191bdb311e83a8015c7)為起點，
已從第一階段 HTTP adapter 擴充為可本機驗證的 WebRTC 遠端子系統。
部署、操作及完整限制見 [remote-access/README.md](../remote-access/README.md)。

## 現有實作

| 範圍                                          | 程式入口                                                                                  |
| --------------------------------------------- | ----------------------------------------------------------------------------------------- |
| API 傳輸選擇、HTTP 相容                       | `vue_frontend/src/transport/api-transport.js`                                             |
| WebRTC Axios adapter、逾時與取消              | `vue_frontend/src/transport/webrtc-adapter.js`                                            |
| 裝置金鑰與 IndexedDB 設定                     | `vue_frontend/src/transport/remote-profile.js`                                            |
| 簽章連線與 Service Worker 頁面介接            | `vue_frontend/src/transport/remote-connection.js`                                         |
| 電腦端 WebRTC 控制                            | `vue_frontend/src/transport/remote-host.js`                                               |
| 原任務通知適配                                | `vue_frontend/src/transport/task-socket.js`                                               |
| 配對、確認與撤銷介面                          | `vue_frontend/insights-addon/remote.html`、`vue_frontend/src/components/RemoteAccess.vue` |
| 媒體 Range、原圖串流、原 fetch 請求           | `vue_frontend/pwa/remote-worker.js`                                                       |
| loopback Agent、金鑰與權限、API/Socket bridge | `remote-access/agent/`                                                                    |
| 有界分塊 RPC、簽章、信令協定                  | `remote-access/shared/`                                                                   |
| Cloudflare Worker + Durable Object            | `remote-access/cloud/`                                                                    |
| 桌面設定、安全儲存、部署與生命週期            | `remote-access/desktop/`、`desktop/src/main/remote-integration.ts`                        |
| 八步精靈、裝置與實際連線診斷                  | `vue_frontend/src/components/settings/RemoteSettingsPanel.vue`                            |

新版側邊欄仍由保留的打包資源構建。`desktop/scripts/insights-bundle-adapter.mjs`
以 AST 定位唯一 API instance 與 WebSocket 建構位置，在掛載前安裝傳輸與任務 Socket 工廠。
來源入口與獨立洞察框架也會讀取相同 origin 的裝置設定；不改寫全域 fetch/XHR/WebSocket。

## 權限與資料邊界

裝置配對與 Django 登入分開處理。每台裝置有獨立 Cookie jar，同裝置的分頁與內嵌框架共用自己的登入，正常取得 CSRF Cookie、
登入與更新 Token；不共用桌面 Cookie，也不變更後端 CORS、CSRF 或認證策略。
完整 SDP、身分、房間、連線及單次 nonce 都納入 P-256 簽章，手機釘選電腦公鑰。
新裝置須透過有效邀請，並在電腦比對裝置金鑰後確認。

Agent 僅可請求固定 loopback 後端的 `/nassav/api/` 與單一任務 Socket 路徑，
拒絕任意目的 URL、路徑穿越、轉址和來源端偽造 Cookie/Origin/代理 header。
信令服務只轉交連線協商；一般 API、照片及影片經過加密 DataChannel，
TURN 只在 ICE 選擇中繼時承載加密流量。

有遠端設定時，API 或媒體連線失敗不會降級到公開 HTTPS 站點的 HTTP API。
設定儲存無法讀取時同樣停止遠端請求。HTTP 仍是沒有配對設定時的預設模式。
寫入操作不自動重送；媒體安全讀取僅在 Peer 已關閉時允許重連重試一次。

## 播放設計調整

本版優先保留原生播放器與既有 Range API，Service Worker 按需代理 2 MiB 分段，
不要求先建立 FFmpeg/fMP4/MSE 播放器，也不先下載整部影片為 Blob。
這能保留既有瀏覽器已支援格式的播放及定位，但不會增加 codec 支援或自動畫質。
大照片另以受控串流讀取；私人內容不進 Service Worker 快取。

後續若需要不相容 codec、自動調整畫質、AirPlay 或無縫背景續播，
仍須另行實作及驗證轉碼、媒體協商或可被接收端存取的播放路徑。

## 驗證與未完成驗收

新增測試涵蓋配對簽章／重播／撤銷、信令角色及憑證、API 路徑及 session 隔離、
分塊／取消、WebSocket 登入過期、媒體 Range／If-Range／串流、二進位 body 與不降級行為。
另在假資料的雙瀏覽器環境實際驗證 QR Code、簽章配對、DataChannel/API 檢查及撤銷斷線。

檢查只涵蓋本次變更與直接相依模組，不執行全倉測試、自動修正或 `pre-commit run -a`。
Cloudflare 正式部署、TURN 真實連線、手機跨網路播放與 iOS 背景行為尚待帳號設定及實機驗收。
桌面已整合 Agent 與受限背景 Renderer；實際 Electron 測試通過隱藏啟動、OS 加密狀態、Renderer 崩潰偵測與手動恢復。
自動啟動、縮到托盤時保持連線、故障恢復與 TURN 皆預設關閉。睡眠／恢復生命週期已有隔離測試，實機睡眠仍待驗收。
設定、部署與未啟用項目見 [桌面使用指南](remote-access-user-guide.md)。

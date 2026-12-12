export const remoteSteps = [
  {
    title: '環境檢查',
    purpose: '確認電腦能啟動 Agent，並具備部署工具。',
    why: '日常連線使用桌面內建環境；第一次部署才需要系統 Node.js 與 npm。',
    instructions: [
      '先開啟 Nyxia，等影片庫正常顯示。',
      '按「檢查環境」，逐項處理未通過的項目。',
      '缺少系統 Node 時，開啟官方下載頁，安裝 Node.js 22 以上版本，再重新開啟 Nyxia。',
    ],
    links: [{ label: 'Node.js 官方下載', url: 'https://nodejs.org/en/download' }],
    commands: ['node --version', 'npm --version', 'pnpm --version'],
    verify: '桌面內建 Node、後端、前端資源、安全儲存及控制埠均需可用。pnpm 僅原始碼構建需要。',
    success: '必要項目顯示通過；部署工具另行檢查。',
    failure: '後端未就緒時先重試影片庫啟動；連接埠被占用時停止另一個 Agent，或到進階設定修改埠。',
  },
  {
    title: 'Cloudflare 帳號',
    purpose: '準備自己的雲端控制平面帳號。',
    why: 'Workers/DO 協助手機找到電腦；Pages 提供 HTTPS 前端。影片和資料庫仍在你的電腦。',
    instructions: [
      '開啟 Cloudflare 控制台，自行註冊或登入。',
      '在本頁填寫 Worker 與 Pages 專案名稱；名稱只使用小寫字母、數字和連字號。',
      '按「登入 Cloudflare」，在外部瀏覽器閱讀權限並自行完成授權；登入不需要先產生發布預覽。',
    ],
    links: [
      { label: 'Cloudflare 控制台', url: 'https://dash.cloudflare.com/' },
      {
        label: 'Wrangler 登入說明',
        url: 'https://developers.cloudflare.com/workers/wrangler/commands/general/',
      },
    ],
    commands: ['npx wrangler@4 login', 'npx wrangler@4 whoami'],
    verify: '按「檢查 Cloudflare 帳號」查看 CLI 的實際回應。登入完成不代表 Worker 已部署。',
    success: 'CLI 顯示已登入自己的帳號。',
    failure: '授權視窗未出現時可依 CLI 回應中的官方連結手動開啟；取消授權後可重試。',
  },
  {
    title: '信令服務',
    purpose: '發布 Worker 與 Durable Object。',
    why: '它負責在線狀態及連線協商，不儲存私人媒體。',
    instructions: [
      '在「服務設定」填入預定 PWA 網址，例如 https://你的專案.pages.dev，儲存後重新產生發布預覽。',
      '確認預覽顯示的 Worker 名稱及允許來源，再按「發布信令服務」。',
      '若程序回傳唯一的正式 workers.dev 網址，精靈會儲存；否則從 CLI 回應複製網址到信令服務欄。',
    ],
    links: [
      {
        label: 'Workers 部署說明',
        url: 'https://developers.cloudflare.com/workers/wrangler/commands/workers/',
      },
      { label: 'Durable Objects', url: 'https://developers.cloudflare.com/durable-objects/' },
    ],
    commands: ['npx wrangler@4 deploy --config <精靈產生的設定檔>'],
    verify: '儲存正式網址後按「驗證服務」；信令健康檢查需回應正確的 Nyxia 協定。',
    success: '發布程序成功，且信令健康檢查通過。',
    failure: '權限不足時回到控制台檢查帳號與 Workers/DO 權限；Origin 錯誤時更新網址再發布。',
  },
  {
    title: 'HTTPS 網站',
    purpose: '發布手機使用的原影片庫前端。',
    why: 'HTTPS 才能安全使用裝置金鑰及 Service Worker；只上傳公開的前端程式。',
    instructions: [
      '首次建立時按「建立 Pages 專案」；已有同名專案可略過。',
      '產生發布預覽，檢查檔案數、大小及被排除項目。私人資料庫、媒體、金鑰和設定檔不在白名單。',
      '確認後按「發布 PWA」。正式網址需與服務設定一致；若修改網址，請同步重新發布信令允許來源。',
    ],
    links: [
      {
        label: 'Pages 直接上傳說明',
        url: 'https://developers.cloudflare.com/pages/get-started/direct-upload/',
      },
    ],
    commands: [
      'npx wrangler@4 pages project create <專案名稱> --production-branch main',
      'npx wrangler@4 pages deploy <已檢查的公開資源目錄> --project-name <專案名稱> --branch main',
    ],
    verify: '按「驗證服務」確認遠端配對頁可透過 HTTPS 開啟。',
    success: '發布成功且配對頁檢查通過。',
    failure:
      '同名專案已存在可略過建立步驟；缺少資源時需更新桌面前端，不能用私人資料夾替代發布目錄。',
  },
  {
    title: '安全金鑰',
    purpose: '建立本機與 Worker 之間的管理密鑰。',
    why: '它允許 Agent 註冊自己的房間。密鑰只留在主程序的安全儲存及 Worker Secret。',
    instructions: [
      '按「產生管理金鑰」，精靈會在主程序產生，並使用作業系統保護後儲存。',
      '按「設定 Worker 管理金鑰」安全傳送到自己的 Worker，不經前端回傳或命令列參數。',
      '若沿用先前設定，可在服務設定輸入原管理金鑰；留空表示保留，不會清除。',
    ],
    links: [
      {
        label: 'Worker Secrets 說明',
        url: 'https://developers.cloudflare.com/workers/configuration/secrets/',
      },
    ],
    commands: ['npx wrangler@4 secret put ADMIN_TOKEN --config <精靈產生的設定檔>'],
    verify: '本機顯示「已儲存管理金鑰」，設定 Secret 的程序成功；最後仍需啟動服務驗證兩端相同。',
    success: '金鑰已安全儲存，且主機能認證信令服務。',
    failure: '安全儲存不可用時不會寫入明文；換 Windows 帳號後可能無法解密，需重新設定。',
  },
  {
    title: 'TURN 備援（選用）',
    purpose: '在無法直接連線的網路中使用加密中繼。',
    why: '部分 NAT 或防火牆無法 P2P 直連；TURN 可提高相容性，但可能產生流量費。',
    instructions: [
      '可以略過，保持 P2P 優先。未啟用時，桌面建立的房間不會核發 TURN。',
      '需要時在 Cloudflare Realtime/TURN 建立 TURN Key，將 Key ID 與 API Token 填入服務設定。',
      '閱讀費用說明，明確勾選 TURN，儲存後分別按「設定 TURN Key ID」與「設定 TURN Token」。',
    ],
    links: [
      {
        label: 'TURN 憑證建立',
        url: 'https://developers.cloudflare.com/realtime/turn/generate-credentials/',
      },
      { label: 'TURN 服務與費用說明', url: 'https://developers.cloudflare.com/realtime/turn/' },
    ],
    commands: [
      'npx wrangler@4 secret put TURN_KEY_ID --config <設定檔>',
      'npx wrangler@4 secret put TURN_KEY_API_TOKEN --config <設定檔>',
    ],
    verify: 'ICE 設定取得成功不等於 TURN 中繼成功；要在實際連線的診斷中看到 TURN 才算使用中繼。',
    success: '實機連線診斷顯示 TURN，並能播放。',
    failure: '沒有 relay 候選時檢查 Secret、房間設定及網路防火牆。費用僅以 Cloudflare 帳單為準。',
  },
  {
    title: '服務驗證',
    purpose: '確認網站、信令、Agent、後端與 ICE 各自的狀態。',
    why: '每項服務都可能單獨失敗，不能只憑發布程序成功就認定可遠端播放。',
    instructions: [
      '按「驗證服務」檢查正式 HTTPS 網址。',
      '回到總覽按「啟用遠端存取」，確認原生確認視窗後啟動。',
      '啟動後再驗證服務，確認 ICE 設定；沒有手機連線時診斷會顯示沒有連線，不會填入範例數值。',
    ],
    links: [],
    commands: [],
    verify: '信令、PWA、後端及 ICE 各有獨立結果。',
    success: '服務在線，必要項目通過；裝置數可以是 0。',
    failure:
      '401/403 通常是金鑰或 Origin 不符；本機控制埠被占用時請停止原 Agent；更新 Worker 後重新驗證。',
  },
  {
    title: '手機配對與實測',
    purpose: '連接自己的 iPhone/Android，並實測外部網路。',
    why: '桌面測試不能取代手機瀏覽器、NAT、行動網路與背景行為驗收。',
    instructions: [
      '在裝置管理按「配對新裝置」，使用手機相機掃 QR Code。',
      '手機按「連線並驗證裝置」，比對手機與電腦上的完整裝置金鑰，再在電腦確認。',
      '手機開啟影片庫並登入。iPhone 使用 Safari 的分享選單加入主畫面；Android 使用瀏覽器的安裝／加入主畫面功能。',
      '關閉手機 Wi-Fi，以行動網路測試播放、跳轉、照片、字幕與回到前景。配對網址不要分享給別人。',
    ],
    links: [],
    commands: [],
    verify: '逐項手動記錄測試裝置、網路與結果；精靈不會自動勾選手機驗收。',
    success: '手機在行動網路能登入、播放並跳轉。',
    failure:
      '配對逾時請重新產生邀請；主畫面 App 若使用不同儲存空間需再次配對；不支援的影片 codec 需另外轉碼。',
  },
]

export const troubleshooting = [
  [
    '遠端存取是什麼？',
    '手機透過加密 WebRTC 通道連回自己的電腦。Cloudflare 只協助協商，TURN 備援才中繼加密資料；資料庫與原影片不會上傳。',
  ],
  [
    '日常如何啟停？',
    '到設定 → 遠端存取按啟用或停止。完成一次性部署後不需再輸入命令。自動啟動與最小化保持連線需自己勾選，預設關閉。',
  ],
  [
    '電腦休眠、關機或結束程式？',
    '遠端連線會停止。系統喚醒後，只有曾啟用「異常時重新啟動」且休眠前正在連線時，才會嘗試重新啟動；失敗仍需查看狀態。',
  ],
  [
    '手機無法連線？',
    '先確認電腦服務在線、邀請未過期、允許來源正確，再檢查防火牆。部分網路需要 TURN。不能直接從候選類型推斷完整 NAT 類型。',
  ],
  [
    '影片不能播放或跳轉？',
    '確認原影片在手機瀏覽器支援的 codec 範圍內，查看網路速度與中斷狀態。此版本沒有自動轉碼或自動畫質；Range 傳輸成功不代表所有格式相容。',
  ],
  [
    'TURN 費用？',
    '只有實際使用 TURN 才產生相應中繼流量；訊號與網站也可能有各自的服務費。診斷顯示連線流量而非帳單，不以假精確數字估算費用。',
  ],
  [
    '如何撤銷裝置？',
    '在裝置管理比對裝置金鑰，按撤銷並確認。資料權限立即取消；雲端憑證撤銷遇到斷網會排隊重試，已發 TURN 憑證仍有短期 TTL。',
  ],
  [
    '如何更新與重新部署？',
    '先更新桌面程式及公開前端資源，再重新產生發布預覽、逐項確認發布。手機關閉所有舊分頁與主畫面 App 後重開，讓等待中的 Worker 自然更新。',
  ],
  [
    '如何移除雲端服務？',
    '先停止遠端存取並關閉自動啟動。在 Cloudflare 控制台確認專案名稱後自行刪除 Workers/DO、Pages 與 TURN Key；精靈不會自動永久刪除雲端資源。本機影片庫可繼續使用。',
  ],
]

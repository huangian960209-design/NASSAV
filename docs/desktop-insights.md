# 新版桌面前端的觀看洞察整合

劇院字幕控制採播放器內的絕對定位，不插入影片旁的 flex 欄位，以免影片縮成半寬。
劇院內只顯示既有字幕語言與關閉選項；生成、模型管理及匯入留在資源詳情頁。
精簡模式必須確認位於劇院 overlay 內；資源頁共用的 player host／stage 類別不代表劇院。
隨機播放的字幕控制放在既有「播放設定」內，關閉設定時隱藏；播放器池只顯示
data-reel-current 標記的當前影片控制，設定重開或換片時同步，不額外建立浮動控制。
字幕選擇採 SubtitleCarouselSelector 單項橫向選擇器；固定等寬箭頭與中央一個文字
節點，任何時刻不渲染相鄰選項。支援箭頭、鍵盤方向鍵與滑鼠／觸控拖曳，放開時
吸附最近選項，切換先滑出再滑入，合計 220ms；減少動態效果偏好會省略動畫。
首項固定為關閉字幕，其餘由可用字幕生成；沒有字幕時只保留關閉字幕，兩側箭頭停用。
預載中的非作用影片隱藏其控制，切換播放槽時同步更新。

關閉佇列時取消播放與預載等待，並釋放兩個影片來源。宿主會在 DOM 移除時立即
清理離場劇院播放器，不等待背景視窗的動畫幀。劇院字幕清單使用 playback_only=1，
只讀既有字幕，不啟動模型查詢或引擎探測，避免拖延其他 API 操作。

離開播放頁或主動清理來源時不顯示播放失敗提示；錯誤處理會確認影片仍在文件內、
仍有來源且具有非主動中止的 MediaError。資源詳情的打包錯誤處理由
player-error-adapter.mjs 增量接入，真正的網路、解碼及格式錯誤仍會提示。
清理來源只移除 src 後呼叫 load，不再設定空字串 URL，避免觸發清理衍生錯誤。

目前工作樹的 `vue_frontend/src/App.vue`、路由與 Navbar 是較舊的頂部導覽入口。
桌面正在使用的新版側邊欄、X 影片、收藏佇列與播放器則保存在打包資源中，且已有獨立修補。
預設 `dev`、`build`、`preview` 現在統一使用這份新版側邊欄應用，不再從舊 `src/App.vue` 啟動。
`build` 會重建洞察模組、接回保留的新版，然後產生新版 `vue_frontend/dist`；原始舊入口仍保留供共用元件維護。
複製資產前先保存入口快照，待版本化資產複製完成後才發布，避免其他建置更新基底時入口指向尚未複製的資產。
新版基底不存在或驗證失敗時會報錯停止，不會回退到舊版。
直接執行 `vite build` 已停用，請使用 `pnpm run build`。

新版完整 Vue 原始碼尚未復原，所以乾淨環境（含容器／CI）必須先提供保留的新版基底；不會改用舊原始碼勉強構建。
開發指令提供新版打包頁面的服務；修改共用洞察元件後需重新構建，不會熱替換整個舊應用。
網頁版構建會更新 PWA 快取版本，但不強制重載使用中的播放器；既有舊分頁須全部關閉後再開啟。

## 更新方式

先在 `vue_frontend/` 執行：

```powershell
corepack pnpm run build:insights
```

再從倉庫根目錄執行（不帶 `--apply` 只檢查）：

```powershell
node desktop/scripts/install-insights-addon.mjs --apply
node desktop/scripts/install-insights-backend.mjs --apply
```

預設只更新工作區的 `desktop/build/native-runtime` 和 `desktop/release/win-unpacked/resources/runtime`。
已安裝副本使用明確路徑：

```powershell
node desktop/scripts/install-insights-addon.mjs --target 'C:\Users\huang\AppData\Local\NASSAV\runtime\0.2.0\frontend\dist' --apply
node desktop/scripts/install-insights-backend.mjs --target 'C:\Users\huang\AppData\Local\NASSAV\runtime\0.2.0\backend\app' --apply
```

完全結束 NASSAV 後重新開啟，桌面啟動流程會使用原本的資料目錄套用 `0035_video_insights`。
登入後在新版側邊欄選擇「觀看洞察」。首次統計從實際播放開始，不推估過往觀看時長。
只重新整理前端無法讓已執行的 Python 程序載入新增模型與 API；需要完整重啟。

## 實作邊界

- 系統設定的「遠端存取」由 `remote-settings-adapter.mjs` 接入同源設定框架，
  保留宿主設定分類與 SVG 圖示，找不到唯一 AST 入口時停止。桌面啟動可同步新前端資源，
  保留舊入口及資源；詳見 [遠端存取指南](remote-access-user-guide.md)。
- `insights-addon/` 是可重建的獨立 UI 與宿主介接碼；沒有舊 Navbar 或登入頁。
  同一構建也輸出 `home-feed/` 的首頁模組，只替換宿主首頁內容；見 [首頁資訊流](home-feed.md)。
- 新版路由載入同源洞察框架，保留外層側邊欄、收藏與劇院狀態；影片詳情連結返回外層應用。
- 宿主以既有推薦連結的樣式插入洞察入口，沿用新版的活動狀態與手機導覽。
- 宿主與洞察頁同步主題及隱私狀態，訊息必須同源且來自指定框架。
- 原播放器進度組合函式只新增目標標記；觀看收集仍使用共用 `insights-collector.js`。
  卡片滑過預覽不標記，也不當成正式觀看。
- X 原生播放器及播放牆可從同源串流 URL 取得影片識別。
- X 詳情頁由 `x-video-detail-adapter.mjs` 將 `XVideoDetailView.vue` 編譯接回宿主，
  共用既有 Vue、API、收藏選單、四星評價及確認彈窗；洞察仍由宿主收集，避免重複追蹤。
  樣式由 `settings-style.js` 載入。比例 ≥ 1.25 為橫式、≤ 0.8 為直式，其餘為近正方形；
  可用內容寬度達 800px 才使用雙欄，影片以原比例 contain 顯示，不因布局切換重新掛載。
  資訊預設閱讀模式，編輯後仍須按「儲存」；封面及刪除功能預設收合。
  尺寸優先讀取回傳的既有尺寸欄位，缺少時由原生 metadata 校正；未新增後端欄位。
  若宿主模組或 runtime 匯出改變，介接器會拒絕無法辨識的依賴；需同步檢查匯出映射。
- 打包原 API 回應只轉交成功操作的事件，不修改原請求、回傳或錯誤處理。
- 後端只增加洞察模組、遷移及註冊區塊，保留打包版本的其他業務修補。

## 保護與復原

自製播放器進度條由 `desktop/scripts/progress-scrub-adapter.mjs` 接回打包宿主。
安裝器沿用 `ProgressScrubPreviewOverlay.vue` 的拖曳處理，捕捉主指標，
拖曳時即時定位，超出軌道限制於片頭／片尾，放開、取消或失去捕捉時結束。
AST 錨點不唯一時停止，保留原始資源供回退。
保留原有軌道、預覽框的顯示條件與影片綁定，不以拖曳補丁調整片長同步或常駐顯示。
驗證：於 `vue_frontend/` 執行
`node --test tests/progress-scrub-preview.test.js tests/progress-scrub-packaged.test.js`。

前端安裝器以 AST 檢查播放器及 API 介接位置，找不到唯一入口就停止，不猜測壓縮變數名稱。
僅複製目前入口可達的模組圖，保留每個原模組，以新雜湊網址避開 immutable 快取。
所有新資源準備成功後才切換 `index.html`。重複安裝以原入口為基準，不疊加事件收集。

`insights-base-index.html` 保留原入口，`insights-addon-manifest.json` 記錄新增資源及版本。
前端復原可將原入口複製回 `index.html`；原 JS/CSS 沒有刪除。
後端被追加註冊的檔案各有 `.insights-base` 備份。
這些是執行資源的復原檔，不是資料庫備份；不應刪除正式資料庫或反向套用其他功能的遷移。

一般 `sync:frontend` 與 `stage:native` 現在會拒絕以舊頂部導覽產物覆蓋新版側邊欄。
只有明確提供 `--replace-from-source` 才允許整包替換；目前不建議使用這個選項。
後續完整恢復新版 Vue 原始碼後，可再移除這層相容介接。

## 驗證

- `node --test tests/insights.test.js tests/insights-packaged.test.js`（於 `vue_frontend/`）。
- `corepack pnpm run lint:fix`、`corepack pnpm run build:insights`（於 `vue_frontend/`）。
- `corepack pnpm run lint`（於 `desktop/`）。
- 以打包後端、隔離資料目錄執行 `tests/test_video_insights.py`。
- 以新版打包前端及虛構 API 資料驗證側邊欄、洞察頁、回顧切章與隱私狀態。

側欄洞察入口新增或切換選中狀態後，透過專用事件請宿主原有滑動高亮控制器
重新量測位置。這修正固定高度導航容器未觸發 ResizeObserver 時，高亮底板
仍留在前一項的問題；不改動側欄配色、尺寸或動畫。掛載與卸載均使用宿主生命週期。

## 洞察頁布局

概覽使用年度回顧橫幅、四項指標、實際日期趨勢、偏好分布、週一至週日熱力日曆、人物標籤關聯及橫向封面推薦。十個既有頁面依六組導覽整理，資料設定與隱私位於頁首。統計 API 與演算法不變；頁面隱藏會停止回顧自動播放。關聯圖提供節點聚焦、縮放及展開，資料不足時使用清單。

設定頁選單圖示統一為 24px 固定欄寬及置中，列高至少 48px，文字起點一致。
依既有設定選單的彩色圖示風格，擴充功能改為拼圖圖示。
保留項目順序、路由與選中動畫；打包模組不符合唯一錨點時停止更新。

擴充功能下載頁採獨立作用域 `src/styles/extension-download.css`，由
`insights-addon/settings-style.js` 構建並連入宿主頁面。套件卡與步驟分區，
下載按鈕固定最小高度 48px 並提高對比；安裝清單使用獨立編號及較大行距。
不修改套件網址、下載版本或安裝流程。

側欄短視窗溢出修正：`vue_frontend/src/styles/sidebar-overflow.css` 透過宿主樣式入口載入。
禁止導覽項目與資源子選單被 flex 壓縮，保留完整內容高度，由 sidebar-body
處理滑鼠滾輪及鍵盤捲動；使用主題邊框色的細捲軸提示可捲動區域。

X 全部刪除修補：根目錄執行 `node desktop/scripts/install-x-delete.mjs` 先檢查，
加 `--apply` 僅替換工作區與已安裝後端的 X 詳情刪除方法，保留 `.x-delete-base` 回退檔。
更新後完全重啟桌面程式；不會執行任何實際影片刪除。

播放占用刪除修補：執行 `node desktop/scripts/install-video-delete.mjs` 檢查，
加 `--apply` 更新工作區及已安裝後端的刪除入口與串流生命週期，保留 `.stream-delete-base`。
完全重啟桌面程式才會接入已登記的串流。安裝本身不刪除任何影片。

完整儲存位置：`node desktop/scripts/install-storage-locations.mjs` 檢查，
加 `--apply` 更新工作區及已安裝後端的儲存設定與字幕／照片路徑支援。
前端仍使用同一個 insights 安裝器；後端保留 `.storage-base` 回退檔。
本次安裝只更新程式碼，不變更任何已設定的資料位置，不搬移檔案。

容量統計卡片顯示於儲存資料標題下方；儲存位置擴充區塊位於原有兩個影片目錄表單之後、目錄用量與檔案清單之前。橋接器更新會參與資產版本雜湊。

# Media Harvest 本機套件下載

「設定 → 擴充功能」提供本倉庫 `TwitterMediaHarvest/` 編譯的 Chrome / Edge ZIP（衍生自上游 [EltonChou/TwitterMediaHarvest](https://github.com/EltonChou/TwitterMediaHarvest)，依 **MPL-2.0** 條款授權與散布）。
下載後解壓，在瀏覽器擴充功能管理頁開啟開發人員模式，載入含 `manifest.json` 的資料夾。

修改擴充功能原始碼後，從倉庫根目錄執行：

```powershell
powershell -File scripts/package-media-harvest.ps1
cd vue_frontend
corepack pnpm run build
```

腳本使用專案自帶 Yarn 4.9.1，安裝鎖定依賴並執行上游 Chrome 開發建置。
需 Node.js 22 以上，首次安裝需網路。此建置不配置上游正式服務憑證。
未配置完整 AWS 服務憑證時，使用本機客戶端資料與下載統計，不執行上游雲端註冊、同步或解除安裝追蹤。
未配置有效 `SENTRY_DSN` 時，不初始化 Sentry 回報或 console 攔截，避免本機版反覆記錄無可用傳輸的錯誤。
打包腳本使用 `--env standalone=true`，在本機版將 monitor 與遠端 metrics 換成無作用的介面，
關閉 metrics / logging / Sentry debug 並檢查成品 JS 不包含 Sentry SDK。
本機版 manifest 版本為上游版號加 `.1`（目前 `4.5.9.1`），名稱附註 `NASSAV local`，
用來區別先前的 `4.5.9` 套件；一般應用錯誤仍照常顯示，不會攔截或隱藏 console.error。
產物為 `vue_frontend/public/extensions/nassav-media-harvest-chrome.zip` 和 `release.json`，
隨前端靜態資產一起部署，不需要新增後端接口。尚未打包時頁面顯示套件未提供。
打包不會自動隨前端建置執行；每次修改擴充功能後必須重新打包。
更新解壓目錄後，需在瀏覽器擴充功能管理頁重新載入擴充功能，並重新整理所有已開啟的 X 頁面。
舊頁面仍持有已失效的內容腳本，會產生 `Extension context invalidated`；只重新載入擴充功能不會替換舊頁面的腳本。
Firefox 需另行建置與簽署，不能安裝此 Chrome 套件。

## 本機指定資料夾

通用設定可另選「照片下載資料夾」，一般照片使用此位置；未指定時沿用主下載目錄。
影片使用主目錄，縮圖與 HTML 仍使用縮圖目錄。照片目的地亦保存於重試紀錄。

擴充功能的通用設定以「本機下載資料夾」取代「詢問檔案存放位置」與「新增子資料夾」。
點選「選擇資料夾」並允許寫入，會立即將目錄 handle 存入擴充功能自己的 IndexedDB，
不需要 NASSAV 桌面版服務，也不會更改瀏覽器預設下載目錄。
瀏覽器僅提供資料夾名稱而非完整磁碟路徑；重啟或撤銷權限後可能需要重新授權。

Chrome / Edge 媒體下載使用單一隱藏的 offscreen document 啟動專用 Worker，透過 File System Access API
在背景串流寫入所選目錄，不開啟下載分頁。寫入成功後才更新完成統計。
需要 Chrome / Edge 116 以上；擴充功能需 `offscreen` 權限。
目錄尚未選取或權限失效時，會顯示通知與工具列驚嘆號；請到設定重新選擇資料夾後重試下載。
同名檔案覆蓋；「依帳號分組」仍可於所選目錄中建立帳號子資料夾。
已移除的舊子目錄前綴不套用到新下載。Aria2 為原有獨立下載器，若啟用仍由 Aria2 處理。
此功能只開放 HTTPS 的 `pbs.twimg.com` 與 `video.twimg.com`，下載失敗不回退到其他目錄。
開啟「下載影片縮圖」後，可在該設定下的「影片縮圖儲存資料夾」選擇獨立目錄，
或點「改用本機下載資料夾」清除獨立設定。未指定縮圖目錄時沿用主下載目錄。
只有影片縮圖使用此目錄；一般推文圖片、影片仍使用主下載目錄。
縮圖目錄 handle 獨立保存在 IndexedDB，重試下載也會保留縮圖目的地。
關閉縮圖下載不清除已選目錄；再次開啟時沿用。Aria2 啟用時仍使用 Aria2 自己的路徑設定。

## 影片推文資訊 HTML

`<article>` 內文不包含 `t.co` 短連結或 X/Twitter 貼文網址；原始貼文連結獨立保留在「查看 X 原始推文」。其他網站的文字網址仍保留。後端讀取舊 HTML 時也套用相同規則，不需要改寫原始檔。

Chrome / Edge 本機下載模式會自動為每支影片儲存同名 `.html`，位置與縮圖相同。
內容包括發文者顯示名稱、帳號、使用者 ID、發布時間（UTC）、推文 ID、原文文字與連結，
並記錄對應影片檔名；有啟用縮圖下載時以相對路徑顯示本機縮圖。
長推文優先使用回應中的 `note_tweet.note_tweet_results.result.text`，沒有時使用 `full_text`。
僅保存實際取得的內容，不額外抓取完整討論串、引用推文或作者個人頁；發文者不代表影片原創作者。

HTML 使用 UTF-8，轉義所有推文與作者文字，保留換行，不含腳本或遠端資源。
關閉縮圖下載仍會儲存 HTML；未指定縮圖目錄時沿用主下載目錄。
HTML 使用獨立背景工作，不計入影片完成次數；寫入失敗會另外通知，不回退到其他目錄。
HTML 和縮圖工作並行，若較晚下載完成，重新開啟 HTML 即可讀取本機縮圖。
Aria2 / Firefox 不包含於本機 HTML 匯出支援範圍。
舊瀏覽器不支援此 API 時會顯示提示；Firefox 不包含在此套件支援範圍。

建置後可在 `TwitterMediaHarvest/` 執行 `yarn node utils/check-local-directory.mjs`。
此整合測試使用隔離 Chromium profile，以 OPFS 模擬系統選取的資料夾，驗證實際套件載入、
IndexedDB、背景訊息、CSP 與串流寫入，並確認不新增可見分頁。
測試透過本機 HTTPS 伺服器供應固定媒體內容，使用臨時自簽憑證與測試 profile 的主機映射；
不操作使用者資料夾、不更改系統 hosts 或憑證設定，也不自動確認系統選擇器。
需 OpenSSL（Windows 預設使用 Git 隨附版本）。
首次執行前可用 `yarn exec playwright install chromium` 安裝測試瀏覽器。

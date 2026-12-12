# Windows 免 Docker 桌面版

新版側邊欄的洞察更新使用[獨立整合流程](desktop-insights.md)，保留既有打包功能。
目前工作區頂部導覽原始碼與桌面入口不同，不要直接用一般前端構建覆蓋新版。

NASSAV Desktop 是完全本機執行的 Electron 桌面程式。安裝包已內建 Redis、
Python backend、三個 Celery workers、Byparr、FFmpeg、N_m3u8DL-RE 與建置後的
Vue UI；使用者不需要安裝或啟動 Docker Desktop。

選配的「系統設定 → 遠端存取」可管理 P2P 背景主機與 Cloudflare 部署，所有自動啟動及背景常駐選項預設關閉。
首次操作與正式環境待驗收項目見 [遠端存取指南](remote-access-user-guide.md)。

## 系統需求

- Windows 10 或 Windows 11 x64
- 建議至少 8 GB RAM、2 GB 可用磁碟空間
- 第一次使用外部來源與下載功能時需要網路
- Ollama 與翻譯模型為外部選配，不包含在安裝包

目前僅提供 Windows x64。內嵌 Byparr 使用獨立 Python 3.14 與 patched Firefox，
backend 使用 Python 3.12，兩者不會使用系統安裝的 Python。

## 安裝與首次啟動

1. 執行 `desktop/release/NASSAV-Setup-0.2.0.exe`。
2. 從桌面捷徑開啟 NASSAV。
3. 選擇影片儲存目錄。
4. 設定至少 8 個字元的管理員密碼。
5. 等待 splash 畫面完成 migration、服務啟動與健康檢查。
6. 以使用者名稱 `nassav` 和剛才設定的密碼登入。

密碼只會在首次建立帳號時傳入 backend，不會寫入桌面設定或日誌。
`SECRET_KEY` 會自動產生並保存在使用者設定目錄。

### 啟動狀態與故障復原

啟動畫面採用 520 × 600 的深色視窗，可拖曳頂部標題列、最小化或關閉，
也可調整大小以顯示首次設定與錯誤詳情。畫面保留六個啟動階段；進度條與
「已完成 / 6 階段」只根據實際完成事件更新，不代表時間百分比。
綠色勾號表示階段完成，紫色旋轉圖示表示執行中，灰色表示等待，紅色表示失敗。
執行中的階段會顯示目前服務與操作資訊。動畫遵循系統的減少動態效果設定。

啟動失敗時，錯誤詳情會自動展開。**查看日誌**會開啟本機的
`%LOCALAPPDATA%\NASSAV\logs\`；**重新嘗試**會先停止上次啟動留下的
受管理服務，再重新執行初始化。設定檔讀取失敗後，可修正 `desktop.json`
並按重試重新讀取。主視窗載入完成後，啟動畫面才淡出。

## 內建服務

NASSAV.exe 會以隱藏視窗啟動：

```text
NASSAV.exe
├─ Redis                         127.0.0.1:6379
├─ Byparr                        127.0.0.1:8192
├─ Django API                    127.0.0.1:9790
├─ Celery worker-default
├─ Celery worker-scrape
├─ Celery worker-download
└─ Electron HTTP/WS gateway      127.0.0.1:9780
```

開啟「區域網路存取」並重新啟動後，只有 gateway 改聽 `0.0.0.0:9780`。Redis、
Byparr 與 Django API 仍留在 `127.0.0.1`。

gateway 提供 Vue 靜態檔並代理 `/nassav/api/` 與 `/nassav/ws/`，因此登入 Session、
CSRF、WebSocket 和 HLS 串流維持同源。Workers 在 Windows 使用
`--pool=solo`。

## 區域網路手機存取

同一 Wi-Fi 的 iPhone Safari 可以開啟桌面版網站，登入後串流影片，並與電腦共用
伺服器上的觀看進度、已看完狀態與收藏。

1. 在 NASSAV 開啟 **系統設定 → 桌面視窗**，打開 **區域網路存取**。
2. 若 Windows 防火牆攔截，只對私人設定檔放行 TCP 9780：

   ```powershell
   New-NetFirewallRule -DisplayName "NASSAV LAN" -Direction Inbound -Action Allow -Protocol TCP -LocalPort 9780 -Profile Private
   ```

   不要放行 9790、6379 或 8192，也不要把 9780 轉到網際網路。關閉這項功能後可移除
   規則：

   ```powershell
   Remove-NetFirewallRule -DisplayName "NASSAV LAN"
   ```

3. 按 **重新啟動以套用**。設定寫在 `%LOCALAPPDATA%\NASSAV\config\desktop.json` 的
   `lanAccess`，下次啟動才套用。
4. 用設定頁顯示的網址，例如 `http://192.168.1.20:9780`。電腦與 iPhone 須在同一個
   私人網路，並用同一個 `nassav` 帳號登入。

尚未在設定裡選過時，仍可在啟動 NASSAV 前設定環境變數 `NASSAV_LAN_ACCESS=1`。
一旦 `desktop.json` 寫入 `lanAccess`，以該欄位為準。

## 匯入既有資料（Compose / deploy-data）

若你先前用 Docker Compose 或 `scripts/dev-local.ps1`，並把 SQLite 與資源放在專案的
`deploy-data/`，桌面版可以直接沿用，不必手動複製檔案。

### 首次啟動時匯入

1. 完全關閉 Compose、`dev-local.ps1` 與舊版 NASSAV（**不可同時寫入同一個
   `db.sqlite3`**）。
2. 開啟 NASSAV，在「首次啟動設定」勾選 **匯入既有資料目錄**。
3. 選擇含有 `db/db.sqlite3` 的目錄（通常為倉庫內的 `deploy-data`）。
4. 影片目錄請選與以前相同的實體路徑（例如 `.env` 裡的 `NASSAV_VIDEO_DIR`）。
5. **管理員密碼可留空**，登入時使用資料庫裡既有的 `nassav` 密碼；若要重設密碼，
   可輸入至少 8 個字元的新密碼。

設定會寫入 `%LOCALAPPDATA%\NASSAV\config\desktop.json` 的 `dataRoot` 欄位。
之後每次啟動都會讀取該目錄下的 `db/`、`resource/`、`config/` 等子目錄；Redis
仍使用該資料樹內的 `redis/`（若存在）。

### 已完成首次設定、要改指向舊資料

1. 關閉 NASSAV。
2. 編輯 `%LOCALAPPDATA%\NASSAV\config\desktop.json`，加入或修改 `dataRoot`（使用
   正斜線或跳脫過的反斜線），例如：

   ```json
   {
     "version": 1,
     "frontendPort": 9780,
     "operatorUsername": "nassav",
     "videoDir": "E:\\NASSAV\\video",
     "dataRoot": "C:/Users/you/Nyxia/deploy-data"
   }
   ```

3. 確認 `videoDir` 與實際 `.mp4` 所在目錄一致，再重新開啟 NASSAV。

### 改回全新本機資料庫

從 `desktop.json` 刪除 `dataRoot` 後重啟，即改回預設的
`%LOCALAPPDATA%\NASSAV\data\`（與 `deploy-data` 分開）。

### 手動複製（選用）

若不想長期共用 `deploy-data` 目錄，仍可將 `deploy-data/db/db.sqlite3`、
`deploy-data/resource/` 等複製到 `%LOCALAPPDATA%\NASSAV\data\` 對應子目錄，並不要
設定 `dataRoot`。詳見下方「資料與日誌」。

### 收藏播放佇列（本機 localStorage）

「收藏的佇列」不在 `deploy-data`，而在瀏覽器 localStorage。換成桌面版後需匯入一次：

- 執行 `scripts/desktop-import-saved-queues.ps1` 查看步驟；或
- 在**仍看得到舊收藏**的分頁 Console 執行上傳至
  `http://127.0.0.1:9780/nassav/desktop/import/saved-playback-queues.json`（PUT），
  重開 NASSAV 後會自動合併並寫入本機。
- 亦可將 JSON 存成
  `%LOCALAPPDATA%\NASSAV\config\saved-playback-queues.import.json` 後重開。

## 資料與日誌

可變資料不放在安裝目錄：

```text
%LOCALAPPDATA%\NASSAV\
├─ config\
│  ├─ .env
│  ├─ desktop.json          （可含 dataRoot 指向 deploy-data 等既有目錄）
│  └─ stack-pids.json
├─ data\
│  ├─ config\
│  ├─ db\
│  ├─ redis\
│  ├─ resource\
│  └─ ...
├─ logs\
│  ├─ desktop.log
│  ├─ api.log
│  ├─ byparr.log
│  └─ worker-*.log
└─ runtime\<desktop-version>\
```

影片位於首次啟動指定的目錄。解除安裝不會刪除上述資料；需清除時，請先關閉
NASSAV，備份需要保留的內容後再手動刪除。

## 桌面視窗（設定）

在 Electron 桌面版登入後，前往 **系統設定 → 桌面視窗**（或
`/settings?panel=desktop-window`）可調整 **無邊框** 與 **全螢幕**，以及
**區域網路存取**。視窗外觀保存在瀏覽器本機儲存，登入後會自動套用，全站有效
（不限劇院模式）。區域網路開關寫在 `desktop.json`，見「區域網路手機存取」。

- **全螢幕**：隱藏工作列並以系統全螢幕顯示；按 `Esc` 可退出，設定開關會同步。
- **無邊框**：隱藏應用程式選單列，並將標題列與內容合併（Windows 使用
  `titleBarOverlay`）。可拖曳頂部導航列（或劇院模式頂部列）移動視窗。
- 純瀏覽器開發環境不顯示此設定分頁；請使用 F11 或系統全螢幕。

## 關閉與復原

按主視窗關閉按鈕時，NASSAV 會縮到 Windows 系統匣並維持背景服務；再次點桌面
捷徑或雙擊系統匣圖示即可立即顯示視窗。要完整退出，請在系統匣圖示按右鍵並選擇
**結束 NASSAV**。

完整退出時，桌面程式依序停止 gateway、Workers、API、Byparr 與 Redis，並清除
PID 記錄。登入後的導覽列在「退出」旁提供 **重新啟動**：確認後會先停止上述
背景服務，再關閉並重新開啟整個桌面程式。瀏覽器開發環境沒有這個按鈕。若程式
異常中斷，下次啟動會先清理先前記錄的程序樹。背景服務意外退出時會有限次自動
重啟，超過上限後將原因寫入 `desktop.log`。

啟動前會檢查 6379、8192、9790 與 9780；不要同時執行 `dev-local.ps1`、舊版
Compose stack 或另一套 Redis。

## Ollama 選配

標題翻譯預設連接 `http://127.0.0.1:11434`。未安裝 Ollama 不會阻止核心服務
啟動，但翻譯任務會失敗。若需要翻譯，請另外安裝 Ollama、下載設定中的模型；
關閉 NASSAV 不會停止使用者自行啟動的 Ollama。

## 開發與打包

```powershell
cd desktop
corepack pnpm install
corepack pnpm run check
corepack pnpm run stage:native
corepack pnpm run dist:win
```

若僅修改 `desktop/` 主程式或外殼設定、無需重建整個安裝包或重新壓縮：

- `corepack pnpm run sync:shell`：重新編譯 TypeScript、打包 `app.asar`，並在約數秒內同步至 `release/win-unpacked` 與本機已安裝目錄（須先完整結束執行中的 Nyxia）。
- `corepack pnpm run dist:win:fast`：假設已備妥 `build/native-runtime` 與圖示，略過完整測試與 LZMA2 高壓縮（使用 `store` 壓縮），快速產出 Windows 安裝包；若僅需更新 `release/win-unpacked` 目錄，可執行 `node scripts/build-windows.mjs --fast --dir`。

`stage:native` 會建立 `desktop/build/native-runtime`，依
`desktop/third-party/manifest.json` 驗證核心執行檔 SHA-256，執行 Python
import 與工具版本 smoke checks，再交給 electron-builder。建置機需先依
`docs/local-dev-windows.md` 準備對應版本的 backend、Byparr、Redis、FFmpeg 與
下載器；最終安裝機不需要這些前置依賴。

安裝包約為 1 GB 級，實際大小受 Python wheels、Byparr browser 與 NSIS 壓縮率
影響。第三方元件版本、來源與授權會寫入隨包的
`THIRD_PARTY_NOTICES.txt`。

## 既有桌面前端的首幀修復

`node desktop/scripts/repair-reel-first-frame.mjs` 需要先安裝前端依賴。
腳本依函式呼叫關係識別既有 bundle 的載入、定位與取消流程，接入
`vue_frontend/src/lib/reel-frame-presentation.js`，保留其他已封裝功能。
無法唯一識別函式時會停止，不會切換該目錄的入口。
腳本同步 staging、兩個 unpacked 發佈目錄與本機 0.2.0 runtime，
並為 JS 依賴圖換新網址以避開 immutable 快取；它不重建 NSIS 安裝包。

隨機播放器定位時用最長邊 1280 像素的暫存畫面接住原有影像，
目標幀回呼後才同時顯示影片並撤掉暫存畫面，避免黑底空檔。
播放器重用到另一部影片時會清除暫存畫面，避免顯示前一部內容。
手機不提供首幀回呼時，則在定位完成、可讀取目前幀後等待兩次畫面更新。
此保護僅作用於帶 `data-reel-role` 的隨機播放器。

## 影片庫啟動優先序修復

`node desktop/scripts/optimize-library-reel.mjs` 補齊桌面後端資源摘要的
`duration`（秒），使影片庫預載可直接定位精華起點。
前端改為目前影片成功開始播放後才啟動鄰片預載。
腳本只更新目前入口可達的 JS 模組並更換網址，保留已有的首幀保護與其他功能；
原始 Vue 元件及後端 serializer 亦有相同修改。此命令不重建安裝包。

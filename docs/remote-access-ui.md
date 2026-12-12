# 遠端存取 UI 重構與樣式排查

## 排查結果

安裝版 iframe 實際載入了主 CSS、CustomSelect 與 QR Code 樣式，網格和間距正常。
瀏覽器 computed style 顯示 `article.bg-secondary` 背景透明。
Tailwind 設定的色名為 `bg-secondary`，生成的 utility 是 `bg-bg-secondary`；元件使用的 `bg-secondary` 沒有對應規則。
同樣問題出現在 `bg-primary`。本次以遠端設定頁專用入口補齊語義背景，避免全站樣式變更。
iframe body 原本另有主背景和最小視窗高度，現在僅此頁採透明背景與單一文件捲動。

## 功能對照

| 分頁 | 既有動作與保護                                                          | 介面變更                                               |
| ---- | ----------------------------------------------------------------------- | ------------------------------------------------------ |
| 總覽 | start、stop、restart；原生確認                                          | 狀態導向主區、必要設定未齊全時導向精靈                 |
| 精靈 | environment、probe、preview、deploy、cancel-job；發布預覽、逐項原生確認 | 垂直八步導覽、閱讀進度、當步部署動作、命令與排解收合   |
| 設定 | save、generate-key；空白保留密鑰、安全儲存與原生確認                    | 清楚欄位、分組、未儲存提示及取消、TURN 憑證按選項顯示  |
| 裝置 | invite、approve、revoke；金鑰比對、QR Code、有效期限                    | 空狀態與設定入口、保留待確認及授權清單                 |
| 診斷 | diagnostics、environment、probe；實際數值與未知狀態                     | 指標骨架、健康檢查、最近錯誤；未累積歷史時不繪製假圖表 |
| 說明 | troubleshooting 與共用精靈內容                                          | 搜尋與預設收合問答                                     |

所有動作保留原 IPC 與安全語義；未調整 Agent、WebRTC、信令或配對協議。
閱讀進度不是部署或實機驗收結果，空裝置與缺少數值不製造範例資料。

## 更新

使用 `pnpm run build` 產生新版入口，安裝來源與實際 runtime 皆須同步。
僅更新 `insights-addon/` 或只確認 HTML 回應 200，不能證明選單、CSS 與主程式狀態正常。
已有桌面主程式同步錯誤時須完整重啟清除；純前端更新可重新整理載入新的雜湊資源。

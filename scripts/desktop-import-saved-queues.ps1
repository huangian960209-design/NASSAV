# 將瀏覽器裡的「收藏佇列」匯入 NASSAV 桌面版
$importFile = Join-Path $env:LOCALAPPDATA 'NASSAV\config\saved-playback-queues.import.json'
$configDir = Split-Path $importFile -Parent
New-Item -ItemType Directory -Force -Path $configDir | Out-Null

Write-Host @'

方式 A（有開著能看到 6 筆收藏的分頁）
  1. 在該分頁按 F12 → Console，貼上並執行：

await fetch('http://127.0.0.1:9780/nassav/desktop/import/saved-playback-queues.json', {
  method: 'PUT',
  headers: { 'Content-Type': 'application/json' },
  body: localStorage.getItem('nassav:saved-playback-queues:v1'),
});
console.log('已上傳；請完全關閉後重開 NASSAV');

  2. 關閉 NASSAV 再開啟，或重新整理 http://127.0.0.1:9780

方式 B（手動貼 JSON）
  接下來會開啟記事本，請貼上 Console 裡 copy(...) 的 JSON 陣列，存檔後關閉記事本，再重開 NASSAV。

'@

if (-not (Test-Path $importFile)) {
  notepad.exe $importFile
  Write-Host "已編輯：$importFile"
} else {
  Write-Host "匯入檔已存在：$importFile"
}

Write-Host '完成後請重開 NASSAV。'

# 本機 AI 字幕

## 獨立翻譯模型與上下文

字幕面板可分別選擇既有辨識品質與翻譯模型。`local` 保留原有低資源模型；
`hy-mt3` 使用本機 Ollama 的 `nassav-hymt3:1.8b-q4`，日文直接翻成繁中／英文。
模型未安裝時選項停用；不使用外部 API，也不自動把新模型設為預設。
本機模型使用先前實測修正過的官方 Hy-MT3 聊天格式，不能以損壞的匯入模板代替。

啟用上下文時參考前後各兩句，逐句翻譯並保留原 ID、數量與時間軸。
原始日文也會保存，以便只更換翻譯模型時重用辨識結果。
`context-translations.sqlite3` 快取鍵包括模型標識、Ollama digest（含量化與模板）、
提示版本、來源／目標語言、原句、上下文及開關；不重用其他版本的快取。
既有 provenance 也納入新模型與上下文設定，手動字幕與來源不明的字幕仍保留。
模型輸出空白、截斷或帶有時間戳／程式碼區塊會失敗，不當作有效字幕儲存。

`0038_subtitle_translation` 保存每次工作的 translation 與 context 設定，重試不變更其他影片。
自動驗證：`uv run pytest tests/test_subtitles.py tests/test_subtitle_translation.py -q`。

Phase 5 沿用同一 `context-translations.sqlite3` 及兩欄 translations 表。
原 64 位雜湊鍵仍保存完整結果，舊版有效結果直接沿用；新增 `draft-v1:`／`refine-v1:`
名稱空間分別保存通過驗證的初稿與完整校正。階段身分包括模型 digest、原 Prompt 版本、
來源／目標語言、原句、前後文、校正策略、原推論參數及完整實際 Prompt。
校正鍵亦涵蓋實際初稿，不會把針對另一份初稿的校正套過來。
每階段回應完整且驗證通過後才提交；校正取消／異常退出可重用初稿，最終字幕仍須整軌完成才發布。
同一翻譯呼叫重用連線；Windows 本機固定磁碟嘗試 WAL，維持 synchronous=FULL，
不支援 WAL 時保留原 journal。網路磁碟及其他平台不主動切換 journal。
讀取時重驗文字；空白、控制字元、程式碼或無效字幕列會失效，只補缺少／無效部分。
保持原有超長校正回覆退回初稿規則，另以 refine_rejected 記錄，不暗中改校正品質策略。

`quality_report.translation_cache` 區分 final／draft／refine 命中、有效階段請求、HTTP 請求與
完成數、無效列及超長校正回覆。完整命中不是新推論，初稿也不會冒充完整校正。
另以 journal_mode 記錄實際 SQLite journal，舊版 reader 仍可讀取相同表格。
正式併發仍為 1、Context 4096、原模型／量化／提示與完整二次校正。
私有服務的 1／2／4、2048 Context、Flash Attention、JSON 批次均僅供隔離量測，
未改共享 Ollama 全域設定，未啟用選擇性校正或更換框架。結果見 [Phase 5 驗收](subtitle-phase5-report.md)。

字幕沿用現有影片庫、登入、CSRF 與 Celery default 佇列。下載與字幕工作各自獨立；
一般影片使用番號，X 影片使用 `x:<id>`。播放器的「字幕」面板可以匯入、產生、
切換語言、查看進度、取消及重試。未安裝引擎也能播放與匯入 UTF-8 SRT。

## Windows 本機引擎

於 `django_backend/` 執行：

```powershell
./scripts/setup-subtitles.ps1
```

安裝器支援 `-EnvironmentPath ABSOLUTE_DIRECTORY`，預設建立 `.subtitle-venv`，
不更改 Django 的套件環境。固定使用 UAV Downloader
`b775a3eb79968846d4b5429c4b50934b94cd7ff6`。預設開發環境會自動找到該 Python；
其他部署將輸出的絕對路徑設定於 `NASSAV_SUBTITLE_PYTHON`，或 YAML
`Subtitles.Python`。API 與 worker 都必須能存取同一個路徑，設定後重新啟動。
不要在已存在的其他應用虛擬環境執行安裝器。

`NASSAV_SUBTITLE_DATA_DIR`／`Subtitles.DataDir` 決定模型與翻譯快取位置，預設是
`RESOURCE_DIR/subtitle-engine`。此目錄必須可寫。字幕暫存音訊使用影片所在磁碟。
原生辨識執行檔來自上游的 Windows 套件；Linux／容器部署需另外提供相容引擎，
目前仍可使用字幕匯入與播放。

### Whisper CUDA 與資源調度

`Subtitles.ASRBackend`／`NASSAV_ASR_BACKEND` 支援 `auto`（預設）、`cuda`、`cpu`。
Auto 只使用有本機實測回條且逐檔 SHA-256 符合的 CUDA 包；初始化、顯存或執行失敗時
記錄原因並在本次任務固定回退 CPU。CUDA 模式失敗即停止，CPU 模式維持原有執行包。
取消與原生程序逾時不觸發 CPU 重跑。只有通過同一模型 SHA-256 驗證的 large-v3 Q5_0
可使用本次 CUDA 回條；其他模型仍走明確備援或報錯，不偷偷換模型。

`Subtitles.CudaRuntime`／`NASSAV_ASR_CUDA_RUNTIME` 可指定已驗證目錄；未指定時使用
`DataDir/subtitle_tools/whisper-cuda/v1.9.1/Release`。其中必須有 `nassav-cuda.json`，
記錄官方 archive 雜湊、模型雜湊、逐檔雜湊及真實推論回條。CPU 套件完整保留。
官方 CUDA 12.4 包在 SM 12.0 完成實測，但其編譯 ARCHS 沒有列出 120，不能宣稱包含
原生 sm_120 cubin；首次相容執行可能有額外初始化成本。無需安裝 PyTorch 或 CUDA Toolkit。

ASR 與 Hy-MT3 翻譯使用同一使用者暫存目錄的 OS 檔案鎖，跨 DataDir 協調。
可用 `NASSAV_SUBTITLE_GPU_LOCK_DIR` 指定共享鎖目錄；所有本機字幕程序必須一致。
程序崩潰會由 OS 釋放鎖，不因殘留鎖檔永久卡住。GPU ASR 至少需要 3072 MiB 可用顯存，
等待最多 120 秒；已有 Ollama 模型仍依原 keep_alive 自然卸載，從不強制卸載外部模型。
翻譯最多等鎖 900 秒。每次原生 ASR 程序結束、釋放 GPU 後才進入翻譯；不修改翻譯品質、
上下文、Prompt 或翻譯請求的 keep_alive。外部不合作的 GPU 程序仍可能搶占資源，執行失敗會依所選模式處理。

`Subtitles.ModelLifecycle`／`NASSAV_SUBTITLE_MODEL_LIFECYCLE` 預設 `dynamic`。
Windows 在共享服務沒有駐留模型時，以獨立 loopback Ollama 程序載入相同 digest、模板與權重；
只複製 manifest 並 hardlink 既有 blobs，不下載模型。整個翻譯階段持有同一 GPU 鎖，
已知後續語言仍使用相同模型時保留程序，最後一軌或階段結束才釋放。
`release` 每完成一整軌就釋放，用於對照；`shared` 回退原共享服務與自然 keep_alive 行為。
原共享服務已有模型、平台不支援或獨立程序無法啟動時，保守沿用共享服務，不卸載其中的模型。
模型身分校驗失敗則停止。取消會先結束請求再清理私有程序；Windows Job 在父程序異常退出時
回收私有服務及其模型子程序。工作紀錄的 `model_runtime`／`model_release` 記錄所有權、啟動、
釋放耗時與卸載回條；共享模型不會收到卸載請求。回退設定後重新啟動 worker 即生效。
對照方法與限制見 [Phase 4A 驗收](subtitle-phase4a-report.md)。

若 Ollama 明確回報 `prediction aborted, token repeat limit reached`，該段捨棄未完成輸出，
只以相同模型及推論參數切換一次精簡提示，使用目標語言明確區隔背景、日文原句與校正初稿，
要求只輸出一份忠實譯文，避免延續原提示的重複輸出；正常請求的 Prompt v4 不變。
初稿及二次校正都保留；其他錯誤與取消不重試。補救使用包含實際提示的獨立階段快取鍵，
來源若完全由至少八個「啊」音日文假名（あ／ぁ／ア／ァ）組成，僅在補救提示中以「あー」
表示同一段持續發聲，避免模型逐字複製而再次循環；含任何對話詞語時不縮寫。
原始文字、上下文、字幕時間及原生證據不變，前一版補救階段快取仍可讀取。
中斷後可沿用已完成補救，不重做失敗初稿；舊 final／draft／refine 快取身分不變。
補救仍遭中止時，面板回報翻譯重複輸出及階段保留，不再誤報引擎安裝故障。
同時在私人 `DataDir/translation-errors/` 保留該段的來源、上下文、階段及實際提示，
後續可直接重放失敗請求，不必重新辨識影片；此診斷檔不作為字幕或快取命中依據。

### 局部時間證據與增量 checkpoint

局部改寫僅在文字與絕對時間範圍仍可靠匹配時保留原生 Token；其他段不連帶降級。
`alignment_summary.states` 區分 `token_aligned`、`segment_aligned`、`boundary_corrected`、
`estimated`、`invalid`。這是證據能力分類，原生 Token 仍是模型估計，並非人工或強制對齊證明。
匹配結果保留 `evidence_sources` 的來源區間／視窗，完整原始資料保存在 `native_records`。
無可靠來源、來源文字改變或重複證據有歧義時，保留對白與句段範圍，拒絕拼接其他來源 Token。

Windows 原生批次每次 heartbeat 可增量保存已完成視窗：必須確認 JSON 已不由寫入者持有、
完整解析且通過同一時間驗證，CUDA 另需當次程序的 CUDA0 證據。取消或程序結束時再檢查一次。
私有 Windows Job 回收 ASR 子程序，父程序異常退出不讓它繼續占用 GPU。
正常仍採原生最大 180 視窗批次，不為增量保存反覆載入模型。
其他平台只在程序退出後擷取完整輸出，不假定能在執行中可靠判斷寫入結束。

新 checkpoint 的 v2 完整性標記包含內容 SHA-256 與身分鍵；鍵涵蓋音訊、模型／執行檔 SHA-256、
解碼參數、Backend 指紋及橋接版本。舊 checkpoint 重新驗證後可遷移；強制 CUDA 仍拒絕 CPU 結果。
原子寫入成功才發布，未完成或毀損 JSON 不計為命中。`checkpoint_plan` 回報視窗數、命中與待處理數，
`checkpoint_save` 回報視窗、裝置及是否在程序執行中保存。無效原生結果另存
`DataDir/asr-window-errors/`，先以同模型對該視窗重試一次，不覆寫異常證據。
仍無效時只把該 PCM 視窗切半重新辨識，最多兩層、四個葉片段；每段及合併結果都須通過原驗證。
固定樣本與中斷恢復結果見 [Phase 4B／4C 驗收](subtitle-phase4bc-report.md)。

SRT 時間先以整數毫秒加總，再一次換算成秒，避免分鐘與小數秒的浮點加法
與原生 token 邊界產生極小差異而誤判重疊；時間軸驗證仍拒絕真正的重疊與越界。
有時間戳的純標點 token 保留在前一段對話，不額外切成純標點字幕，亦不刪除文字或時間證據。

Phase 5.8 的 runner 依路徑、device／inode、大小、mtime／ctime 與讀取前後身分，
重用同一次完整 SHA-256，讓資產驗證、CUDA 模型檢查及 checkpoint 身分共用結果。
只在同一 runner 記憶體內有效，下一任務仍重新驗證；變更、替換及取消不繞過檢查。
增量已驗證且原子發布的視窗，批次返回後先比較完整結果相同，才免除重複驗證／雜湊／寫入；
不同結果會失敗，不以第一次通過為由接受後來變更的原生輸出。

`quality_report.asr.performance` 提供巢狀 inclusive／exclusive 計時、heartbeat、
writer-handle 檢查、JSON 解析、checkpoint checksum／發布及資產雜湊計數。
原生 wall_seconds 包含橋接 callback；internal_ms 是原生日誌回報，兩者不可重複相加。
未獨立觀測的 CUDA 初始化不臆測為零。私有工作區 asr-diagnostics.json 在退出時保存；
父程序讀取有界回條，失敗工作也保留 asr 報告。不新增遙測子程序或背景 GPU 工作。
asr_assets／asr_vad／asr_loading／asr_validation 進度分別表示資產、VAD、載入與結果驗證；
GPU 鎖及顯存等待使用 waiting_gpu，辨識百分比仍取實際已驗證視窗數。

任務 `quality_report.asr` 記錄 requested、fallback_reason 與 events：實際 device、
checkpoint 命中、等待耗時及 CUDA0 證據。面板顯示執行紀錄與備援原因，等待顯存時顯示
`waiting_gpu`，不捏造百分比。私人路徑與完整例外只保留在引擎日誌。
原生 CUDA 失敗時，回退 CPU 覆寫暫存 log 前，先將完整原生日誌與 traceback 保存至
`DataDir/asr-errors/<diagnostic_id>.log/.json`；Auto 備援回條只含識別碼與不含私人路徑的原因。
CUDA 視窗快取加入驗證包指紋，避免將舊 CPU 結果誤當新 GPU 推論；有效舊 CPU 快取仍可用。
Auto 可沿用同模型、同音訊且重新驗證通過的 CPU checkpoint，明確記錄 CPU 來源，
只對缺少視窗啟動 CUDA；強制 CUDA 拒絕沿用 CPU 備援結果，不把它當成 GPU 驗收。
純後製與重新翻譯不要求 CUDA 執行包，不會因此啟動 ASR。

安裝與隔離基準操作見 [腳本說明](../scripts/README.md)。回退時設 `ASRBackend: cpu`
並重新啟動 API／worker；保留兩套資產，不需刪除模型或快取。

Windows 原生模型載入器遇到中文路徑時，橋接層使用同一目錄的 8.3 短路徑，
不複製或移動影片／模型。如果磁碟未提供可用短路徑，將模型目錄與影片所在目錄
改設為 ASCII 路徑後重試。檔案仍使用原有名稱。

字幕呼叫固定選擇本機翻譯，不讀取另一個 UAV 應用的偏好或 API 金鑰。
首次產生會下載上游校驗的模型／執行套件；完成後可離線使用。自動品質使用
ReazonSpeech，快速／均衡／高品質使用上游 Whisper 設定，VAD、時間軸映射與
日文到英文到繁中的翻譯均由固定版本引擎處理。固定樣本效能實測見
[Phase 2.5／3 驗收](subtitle-cuda-report.md)；沒有人工參考，不宣稱辨識準確率。

## 檔案與快取

Windows 讀取進度檔時可能短暫阻擋原子替換；橋接層以獨立暫存檔重試發布。
進度通知持續寫入失敗時略過該次通知，不中斷模型下載或字幕計算；最終結果檔
仍必須成功寫入，持續的儲存錯誤會讓工作失敗，避免誤報完成。

固定版本 UAV 的翻譯子程序有獨立的進度回條，橋接層會在主程序及 Windows
spawn 子程序都安裝相容處理。僅對存取／分享鎖定錯誤進行有限重試；可略過的
範圍限於 `uav-translation-worker-*/progress.json`。SRT、最終結果與磁碟已滿等
其他錯誤仍會回報失敗，不修改第三方安裝檔或忽略真正的儲存故障。

日文辨識結果發布使用另一條 `_atomic_copy` 路徑，也對 Windows 存取／分享鎖定
進行最多 20 次有限重試。字幕檔必須成功寫入，持續拒絕存取或磁碟已滿仍會失敗；
不會將必要字幕檔當成可略過的進度通知。

Whisper 在正常片段間可能回傳起訖相同的零長度解碼片段。橋接層僅略過時間戳與
毫秒偏移一致、位於音訊範圍內且順序及文字格式有效的零長度片段，再交回上游
重新執行完整驗證。負時間、重疊、超界、時間戳不一致或其他無效內容仍拒絕；
不延長或虛構片段時間。正常字幕的文字及時間保持原值。

同影片名稱的 `.ja.srt`、`.en.srt`、`.zh-TW.srt` 以及無語言後綴 `.srt` 可被發現。
API 即時轉為 WebVTT，保留絕對時間，供 HTML video 原生字幕軌與全螢幕使用。
UTF-8 SRT 限制 32 MB；拒絕無效時間軸、非白名單語言與逃逸路徑，不接受客戶端
指定影片路徑。字幕文字以純文字轉義，不執行匯入標記。

匯入不覆蓋任何既有字幕；同語言存在時回傳 409。要更換手動字幕，先自行備份並
調整側車檔。上游 `.uav-subtitles.json` 保存模型、媒體與內容雜湊：生成工作可
重用有效字幕、補缺少語言，並保留未知來源或手動編輯的字幕。再次點擊產生可讓
引擎依 provenance 判斷是否需要更新。原影片不被修改。

## 背景工作與批次補齊

UAV 內層音訊與辨識暫存也使用目前工作目錄，統一受 SUBTITLE_WORK_DIR 控制，
不再在影片旁建立 uav-subtitle-\* 資料夾。正常結束及合作式取消會清理暫存。

取消狀態超過 60 秒仍未收尾時，查詢會將殘留工作轉為已取消；此寬限涵蓋
30 秒合作式取消與 15 秒子程序樹清理，不需等待一般執行工作逾時。

不需要另開佇列，既有 Celery default worker 即可執行；每個 worker 預設單併發。
單一影片只保留目前工作的狀態；重試產生新的 attempt，舊投遞不能領取新工作。
取消使用上游的合作式取消；超過 30 秒無回應會結束本次子程序樹。單次工作上限
12 小時。worker 每秒更新心跳，執行中超過 10 分鐘無心跳、排隊超過一天的工作
會在查詢／重試時標成失敗，避免永久卡住。引擎錯誤寫到後端日誌，API 不揭露路徑。

```powershell
uv run python manage.py subtitle_library --limit 20
uv run python manage.py subtitle_library --enqueue --mode all --quality auto --limit 20
```

預設只列出已入庫且檔案存在、缺少所選語言的影片；`--enqueue` 才建立工作。
`--limit` 為 1–1000，`--mode` 為 ja/en/zh/all，`--quality` 為 auto/fast/balanced/quality。
可由既有主機排程週期呼叫補缺；本次不自動為整個影片庫啟動大量辨識。

## 新版桌面接入

字幕面板以引擎既有 stage／progress 顯示階段式進度；百分比標示為「階段進度」，
不以假定權重換算整片百分比。未知或尚無可計算進度時顯示流動條，完成工作才
顯示 100%。日文輸出省略翻譯階段，下載／準備模型時顯示對應階段。
取消與失敗保留真實狀態，動畫遵循減少動態效果偏好。

字幕面板從 `insights-addon/host.js` 接回保留的播放器，不替換側邊欄或重建影片。
影片／X 詳情與洞察片段播放器支援字幕，播放牆與未標記的滑過預覽不插入面板。
`pnpm run build` 會把面板包含在新版前端。後端用既有增量安裝器：

```powershell
node desktop/scripts/install-insights-backend.mjs --apply
```

命令在倉庫根目錄執行；只更新工作區 runtime。已安裝版需明確指定 `--target`
後端 app 目錄，並設定該執行環境的字幕 Python 路徑，再完整重啟套用遷移 0037。
API 路由與資料庫格式分別見 [接口說明](interface.md)、[資料庫說明](database.md)。

## 進階品質與模型管理

播放器提供快速、均衡、高品質、極致四種預設，並允許自訂。極致採完整
Whisper large-v3 Q5 與 Hy-MT3 7B Q4，可選二次翻譯校正及疑似異常片段重辨識。
既有 CPU 翻譯與 1.8B 路徑仍可使用。模型管理可查看、下載或取消準備白名單模型；
使用既有持久化工作與單併發佇列，不自行啟動全庫翻譯。

重辨識以重複文字、相鄰重複句及文字密度篩選，並非模型信心分數。每次最多
12 個、不超過 30 秒的原字幕區間，以完整 large-v3 重辨識，只替換文字，保留
字幕編號及時間。只有 provenance 雜湊吻合的程式生成日文字幕可修改；手動字幕
略過，結果記錄在 quality_report。沒有語音時保留原文。

二次校正以原文、鄰句及初稿重新翻譯，保留時間軸；快取包含模型 digest、提示
版本及校正選項。1.8B 與 7B 使用各自官方對話模板；拒絕控制 token、空白及截斷
輸出。選用校正不代表保證語意正確。

模型檔案存在與完整性驗證分開：管理介面顯示安裝狀態，啟用時由引擎驗證。
完整 large-v3 Q5 固定 SHA-256；Hy-MT3 由本機 Ollama 管理 digest。介面顯示磁碟
空間、CPU 執行緒與 Ollama 實際模型／顯示記憶體配置；不足時可改用較小模型。

比較工具見 scripts/benchmark_subtitles.py：相同片段比較耗時、字幕數量、時間軸、
runner 記憶體峰值及 Ollama 配置。有人工日文參考才計算 CER；沒有參考不產生
準確率或漏譯率。runner 記憶體不包含原生 ASR 子程序與 Ollama。產出的 JSON
包含字幕文字，請自行保管。英文合成語音與靜音只用於技術通路驗證。

## 智慧分段與時間軸（0041）

### 字幕管理與後製（0042）

### 字幕文字與顯示最佳化

### 人物詞庫與人名著色

人物詞庫目前支援刪除與每影片候選排除：編輯時先暫存於前端，儲存時一次提交 characters 與 excluded，
通過 revision 檢查後原子替換；寫入鎖確保同 revision 的並行保存只會有一筆成功。
刪除僅移除詞庫人物與其色彩映射；原字幕、翻譯及時間戳不變。
刪除並排除另外保存完整名稱／別名、來源與時間。重新辨識跳過完全相同的排除名稱，解除排除後可再次辨識。
舊客戶端省略 excluded 時不會清掉排除紀錄。前端關閉未儲存詞庫時要求繼續編輯或捨棄修改，
保存失敗保留草稿；只有成功保存後才更新播放器著色。

管理區新增 entities 獨立工作：優先讀取有效日文原始辨識快取，否則讀取既有日文 SRT。
既有 Hy-MT3 7B 可用時提出上下文候選，並驗證每個名字實際存在於輸入；未就緒時只用
敬稱規則候選。兩者皆不提供校準 NER 機率，候選必須由使用者確認才著色，不做說話者辨識。
此工作不啟動 ASR、不改字幕內容、時間與分段。缺少日文來源明確失敗，不自動生成。

每影片的 entities/路徑雜湊.json 保存版本、revision、人物 ID、三語名稱、別名、色盤索引、
確認狀態。色彩由穩定 ID 決定，使用者可確認、取消、修改名稱、色彩或手動合併；同姓不自動合併。
並行編輯以 revision 檢查，更新時拒絕執行中的字幕工作。JSON 原子發布，原 SRT 保持純文字。
GET 附帶各語言字幕目前出現位置（Python 字元索引及 cue 編號／時間），不將舊偏移套到新分段。

播放偏好提供關閉、個別顏色、統一顏色，存於本機 localStorage；切換不啟動生成工作。
Overlay 僅用 textContent 與 span 著色，敬稱維持白色；別名衝突時不著色。
video-only 全螢幕使用暫時的 cue class 與共用 CSS，離開時還原 cue 原文字，絕不寫回 SRT。
跨語言名稱需在人物詞庫確認對應，不憑名稱相似度猜測同一人；不自動改譯名。

一般播放的字幕改由 `subtitle-overlay.js` 讀取同一原生 TextTrack.activeCues，
以 video.offsetLeft + clientWidth/2 作水平基準，CSS translateX(-50%) 置中。
原字幕軌在此模式為 hidden，保持原生時間同步但不繪字，避免同時顯示兩套字幕。
video 本身進入原生全螢幕時改回原生字幕並隱藏 overlay；父容器全螢幕仍使用 overlay。
字幕文字只透過 textContent 顯示；seek、字幕切換與尺寸改變同步更新，卸載清除事件與觀察器。

原生 cue 明確設定 position=50、positionAlign=center、align=center，避免自動錨點
與 78% 寬度組合產生偏移。位置以 video 的原生字幕區為基準，沿用字級、背景及垂直位置。
WebVTT 輸出亦在每條 cue 寫入 `position:50%,center align:center size:78% line:90%,end`，
不依賴前端 load callback 才套用定位；cuechange 時同步校正原生 cue 設定。
文字處理順序改為語意換行之後再清理標點，每行首尾逗號、空白行與重複問號等會清理；
短句中「嗯、好、不、那個啊」後的停頓逗號改為空格，其他句中語意逗號保守保留。
不以通用刪逗號規則猜測所有句子的語意，時間戳與版本還原機制保持不變。

新工作的單段目標 16 字、上限目標 32 字、單行 18 字、兩行、最長 4.5 秒、停頓門檻
300ms；既有工作仍沿用已保存設定。限制為軟性目標，無可靠音訊切點時保留時間區間並
回報 long／wide 警示。分段使用原始標點，輸出前才套用 SubtitlePunctuationNormalizer：
移除句號及尾逗號，保留小數、網址、常見縮寫、刪節號、問號與驚嘆號。
原 ASR payload／token 快取不變，來源 SRT 雜湊同步更新。

管理區新增 punctuate（僅清理標點）、reflow（僅最佳化換行）。可在沒有時間快取時執行，
不啟動辨識或翻譯，保持 cue 起訖時間，並沿用原子發布及版本還原。手動字幕仍受保護。
換行以標點／空白作保守邊界，優先單行，兩行避免尾行少於四字；不假設能識別所有專名，
無安全邊界時不硬切連續中文字或英數網址，也不裁切內容。

播放器採原生 VTT cue 的 size=78、置中、line=90，字級依影片容器 ResizeObserver 調整，
共用樣式提供透明背景。原生全螢幕仍使用同一字幕軌；超長且無詞界字幕由瀏覽器安全換行
完整顯示，可能超過兩行，不能以隱藏內容強制兩行。部分 ::cue 樣式支援因瀏覽器而異。

Whisper 最後一段的原生結束點若略超出音訊尾界，橋接層保留原始結束點與文字，
僅在起點仍位於音訊內、offset／timestamp 一致，且超出量不大於
`min(2000ms, max(1000ms, 音訊長度的15%))` 時收回實際音訊尾界，再重跑完整驗證。
不調整段落起點，不刪除對話；負值、重疊、時間欄位不一致及更大超界仍拒絕。
此邊界修正標示 estimated-audio-boundary，無法符合範圍的 token 對齊退回句段時間，
不宣稱精確強制對齊。重試時已通過的視窗快取會計入辨識階段進度。
局部重辨識只保留主影片原始辨識紀錄；短片段重辨識的相對時間不會混入主影片清單。
來源文字局部更新時，逐段依絕對時間範圍及正規化後完整文字匹配原生 token；只保留完全
涵蓋該段文字、且落在原時間範圍內的 token，不按字數分配時間，也不借用其他時段的相同對白。
改寫、原生 token 無效或無法安全匹配的區間個別保留原段落時間，不再整片回退。
有效紀錄保存在快取 records，原始模型證據另外保留於 native_records，不覆寫原始資料。
timing.alignment_summary 區分有細部時間戳、保留段落時間及原因；它統計的是來源區間，
不一定等於重新分段後輸出 cue 數量，也不代表已人工驗證語音同步。
若確實改寫來源文字且缺少相應 token 對齊，仍保守保留句段時間。

Whisper 批次輸出先逐音訊視窗嚴格驗證。無效時間戳的視窗先重試一次，沿用同一模型
及原音訊，加入原生 `--max-len 80 --split-on-word` 重新解碼；不均分時間、不跳過對白，
重試仍無效時，僅對該視窗的原始 PCM 進行有上限的切片重辨識，最多兩層，少於四秒不再切。
不均分既有對白的時間：每個切片重新推論，驗證後依精確 PCM 起點平移原生 cue／token；
重組時保留原生回應與裝置證據，全部通過才存回視窗 checkpoint。任何葉片段仍無效就失敗，
取消語意及已通過的其他視窗快取保持不變。`timing_subdivision` 事件標示成功恢復的視窗。
通過驗證的 full JSON 以音訊內容、模型路徑／大小／mtime、執行檔大小／mtime 及
橋接版本存於引擎資料目錄 `recognition-windows/`；使用前再次驗證。變更音訊、模型
或執行檔使快取失效；快取寫入失敗不阻擋有效辨識。此快取含原對白，沿用引擎資料目錄。
新機制只能重用啟用後保存的視窗；先前已失敗並清除的暫存無法追回。
字幕面板重新開啟時恢復目前工作的模型、語言及參數，避免失敗工作顯示為另一組預設。

新快取的 layers 分別記錄 asr、alignment、segments 版本與 SHA-256；任何一層驗證
不符都拒絕後製。舊版沒有 layers 的快取仍須通過媒體身份、來源 SRT 雜湊與文字完整性
驗證，成功後製後補上各層版本。翻譯及輸出仍沿用既有模型／上下文快取鍵與 provenance。

面板分為字幕管理、AI 生成、進階設定；已存在字幕時預設管理，否則預設生成。
品質預設為快速、平衡、高品質、極致品質；自訂模型、上下文與斷句參數集中在進階設定。
字幕來源、保護狀態及檔案可讀狀態透過完整 GET 回傳，純播放查詢不增加模型探測。

`languages` 保存後製選取語言。resegment／舊 segment_only 只讀有效快取，絕不自動
執行 ASR 或翻譯。譯文只允許合併完整且邊界吻合的已映射字幕；新切點落在譯文內時，
整批操作在寫入前失敗，提示改選日文或明確重新翻譯。retranslate 保留來源分段，
只更新選取翻譯；完整重生才允許重新辨識。此規則取代下方早期「缺快取重跑辨識」行為。

目前固定引擎未暴露獨立強制對齊 provider；realign／optimize 明確回報未支援，
UI 停用並顯示原因，不把重跑 ASR 當作對齊。不新增無效或不會生效的對齊參數。
時間戳快取缺失時提供明確的完整重生選項，須由使用者自行選擇。

成功後製、重新翻譯與完整重生保存最多五個可還原版本，位於 timing-cache 下的
`.history.json`。還原需選擇該版本全部語言，並驗證目前內容仍符合後製後的雜湊；
已手動修改者拒絕還原。SRT、provenance 與快取以原子單檔寫入，發布失敗時嘗試回復
本次寫入，保留版本日誌供故障復原；不宣稱跨檔案作業系統交易。工作維持單影片去重。
各任務的進度只顯示必要階段，跨分頁保留取消、重試及錯誤訊息。

生成順序為辨識 → 原生時間戳保留 → 來源分段 → 逐段上下文翻譯 → 時間軸檢查。
Whisper 使用 full JSON token offsets，不盲目啟用 DTW；ReazonSpeech 保留 token、
timestamps、durations 與 log probability。Whisper 時間標示 estimated；ReazonSpeech
缺少 durations 時標示 estimated-end，不宣稱精確強制對齊。無法完整對應 token 文字時，
保留原 ASR 區間。停頓、標點及詞語邊界決定切點，數字及否定詞連接處避免切割；
不按字數平均攤分時間，不按繁中譯文長度映射日文音訊。未加入 WhisperX 或新模型。

原字幕面板提供可配置軟性目標：enabled=true、line_chars=18、max_lines=2、
max_seconds=5、min_seconds=0.8、chars_per_second=9、pause_ms=400。
行長、閱讀速度與過長／過短字幕回報警示，不保證語法或專名識別，不硬切連續日文。
檢查器拒絕時間重疊、無效區間、來源文字遺失及翻譯時間映射改變；取得完整音訊時長時
檢查超界。它不能單憑模型時間戳證明語音同步或沒有提前顯示，實際品質仍需人工對照。

`timing-cache/<影片路徑雜湊>.json` 位於引擎資料目錄，分層保存原始 ASR payload、
token／句段時間、可用信心資訊及來源分段；以媒體身份、版本與來源 SRT 雜湊驗證。
此檔含對白文字，與翻譯 sqlite 快取、各語言 SRT 分開保存。

處理方式：generate 補齊；resegment 優先重用有效快取、缺少時重跑原生辨識；realign
重跑現有辨識取得時間；retranslate 保留日文與分段、重新檢查所選翻譯；regenerate
重新辨識並生成所選語言。翻譯可重用同模型／上下文／提示版本的有效快取。
分段改變會使程式翻譯失效，本次只生成選取語言，其他語言下次要求時更新。
所有操作只更新 provenance 雜湊吻合的程式字幕，原影片及手動修改保留。
獨立字幕目錄僅更新仍吻合先前來源的鏡像，不覆蓋該目錄內手動修改。
取消、心跳、重試與工作去重沿用原流程；部署需套用 0041 遷移並更新 runner 與面板。

## 來源與授權說明

依 [UAV 字幕文件](https://github.com/Alos21750/UAV-Downloader/blob/b775a3eb79968846d4b5429c4b50934b94cd7ff6/docs/ai-subtitles.md)
的公開介面呼叫獨立安裝的引擎，不將下載器或 GUI 搬入 NASSAV。
UAV 採 Apache-2.0；模型另有授權，包含 FuguMT 的 CC BY-SA 4.0。
重新散布引擎或模型時須保留上游及各模型授權，詳見上游 THIRD_PARTY_NOTICES.md。
本次不包含雲端翻譯、字幕文字編輯器或全文搜尋。

人物候選辨識會以本機 Hy-MT3 7B 補上繁中譯名與英文羅馬字；重新執行也會補齊既有人物的空白譯名，保留已填寫的名稱。模型不可用或回傳格式無效時回報失敗，不寫入半套詞庫。三語名稱仍需人工確認，不改寫字幕。

人物辨識會利用時間一致的日中字幕，建立有原文依據的 zh_aliases 姓名對照。啟用人物標示並確認人物後，中文字幕顯示採用詞庫 name_zh；日文與字幕檔原文保持不變。既有詞庫需重新執行人名辨識以建立對照；不依發音模糊替換，無對齊證據時不改名。

字幕版本基礎：versions.py 以影片路徑雜湊隔離版本目錄，內容以 SHA-256 命名不可變 SRT 備份，index.json 記錄 revision、parent_revision、origin、operation、created_at。任務前後保存快照；repair_versions 先備份再接受現有指紋，不改寫成 AI 原始來源；restore_revision 使用 expected_revision 拒絕舊版請求及外部修改。播放器每三秒查詢字幕，以內容 SHA-256 作穩定版本識別。
限制：目前仍沿用兩份字幕的鏡像發布方式；初次生成／多語言提交尚未全面改為原子 Active Revision 切換。換軌尚未實作載入成功後交換，跨裝置與中斷恢復需後續驗證。這不是完整版本管理重構驗收。

增補：任務服務現在在寫入前持久化 pending.json 恢復日誌，失敗、取消或下次重試會恢復字幕、鏡像、provenance、時間快取與版本索引。成功後移除日誌；前端新版載入完成才交換同語言舊 track，載入失敗保留舊字幕，連續更新以請求代次丟棄舊回應。上述恢復與換軌已通過單元測試；多裝置、PWA 及遠端 P2P 實機驗收尚未執行。

時間快取配對：pipeline.bind_cache 在生成收尾及快取後製入口，將可處理 records 綁定目前有效日文字幕；native_records 保持不變。只保留文字與絕對時間吻合的 token 證據，其他片段保留目前 cue 時間及完整對話並標記 segment-only。不得僅更新 source_sha256 讓不同對話共用舊 records；版本、媒體、指紋與 layers 驗證仍須先通過。

已接受版本與底層引擎：只有明確 regenerate／retranslate 且具有 recovery_origin、accepted_sha256 與實際檔案完全吻合時，橋接底層 manual 判定為可更新版本；普通生成、未知來源及修復後再次被外部修改的字幕仍保留。重新翻譯不啟動日文 ASR。

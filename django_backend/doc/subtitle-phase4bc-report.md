# Phase 4B／4C：時間證據與中斷恢復

此處保留 Phase 4 交付時紀錄；後續翻譯工程與驗證見 [Phase 5](subtitle-phase5-report.md)。

2026-12-06，沿用 Phase 4A 的 Windows／RTX 5060 Ti 8 GB／Ollama 0.40.21 環境。
本文件記錄 Phase 4 剩餘工程與驗證；沒有提前修改 Phase 5 翻譯併發、提示或校正策略。

## Phase 4B：逐段時間證據

舊根因是主影片辨識後，局部重辨識改寫了一段文字；整片來源文字一致性驗證失敗，
曾使全部 220 段回退為 segment-only。本次開始前的工作樹已有逐段匹配，
本次沿用它並補足精度狀態、來源視窗紀錄、回歸與離線抽查工具，不重寫斷句規則。

只在絕對時間範圍與完整正規化對白都吻合時採用原 Token；跨新切點的 Token 不切割或均分。
重複／重疊證據、改寫文字、負值、超界或無法完整還原對白時保守退回該段句段時間。
完整原始證據保留在 native_records，匹配結果的 evidence_sources 保存來源時間及 window_start。
即使全部來源都無法可靠映射，仍逐段保留完整對白及來源範圍，形成全片保守回退。

狀態為 token_aligned、segment_aligned、boundary_corrected、estimated、invalid。
狀態描述可用證據；Whisper Token 時間仍為模型估計，不能當成人工或強制對齊結果。

下表是對 Phase 4A 保留的原始證據做離線重新匹配，方便隔離 4B 的影響；
最終 4C 另跑新一輪原生辨識，其細部統計以各輪 result.json 為準。

| 固定 PCM | 來源區間 | 保留 Token | 句段／降級 | 狀態細分                                        |
| -------- | -------: | ---------: | ---------: | ----------------------------------------------- |
| 60 秒    |       12 |          9 |          3 | token 6、boundary 3、segment 3                  |
| 300 秒   |       66 |         62 |          4 | token 59、boundary 3、segment 4                 |
| 1800 秒  |      220 |        204 |         16 | token 186、boundary 18、segment 15、estimated 1 |

1800 秒保留 Token 的來源區間為 92.7%；16 段降級中只有一段因文字改寫，其餘為原生 Token
缺失或無效。不以來源區間數／輸出句數推算辨識準確率。離線重新匹配、斷句、時間邊界及
對白完整性檢查通過；來源區間數與最後輸出 233 句的統計單位不同。

本機原始檢查保留於 `tmp/subtitle-phase4bc-20261206/timing-60/`、`timing-300/`、
`timing-1800/`；最終來源歧義防護的重驗包在 `timing-1800-final/`。
其中 cpu-cuda-review.json 並列歷史 CPU／CUDA 與最終 CUDA 對應區間字幕，優先包含改寫段，
配合六段 WAV 供人工聽辨，不把字幕間文字差異直接當作錯誤率。
每份 audit.json 有來源文字、時間、降級原因及 WAV 片段，時間相對固定 PCM；
原影片的截取起點沿用 Phase 1/2 紀錄。人工音訊抽查為 pending，沒有宣稱人工驗收完成。

## Phase 4C：原生輸出與 checkpoint

固定 whisper.cpp CLI 每個輸入視窗各寫一份完整 JSON，原橋接層卻要等整批返回才保存。
因此取消即使發生在數個視窗已完成之後，也會損失該批尚未發布的有效辨識結果。

新橋接層沿用上游 heartbeat，在 Windows 以排除寫入／刪除共享權限的檔案 handle
確認寫入者已關閉檔案，再完整解析並使用原時間驗證器檢查；CUDA 另要求當次程序的 CUDA0
證據。未完成、仍在寫入、來源不符或時間不合法的結果不會發布。程序退出或取消後再擷取一次，
不攔截或吞掉取消／逾時例外。私有 Windows Job 在 runner 異常退出時回收其 ASR 程序，
避免 GPU 孤兒程序；不接管外部程序或共享 Ollama。

v2 checkpoint 使用既有原子發布函式，含完整 payload 的 SHA-256 及來源身分鍵。
鍵包含音訊、模型及執行檔雜湊、解碼參數、原有來源／Backend 指紋及版本。
同一 runner 依不可變資產的路徑／大小／mtime 快取模型雜湊，避免每個視窗重讀模型。
舊 v1 重新驗證後可遷移，Auto 可沿用明確 CPU 結果，強制 CUDA 仍拒絕 CPU checkpoint。
保留有問題的原生 JSON 後，只對無效視窗重試一次；既有有效視窗不因重試被清除。

Linux 等平台未假定可在程序執行中確認寫入結束，仍可在已回收程序後保存完整結果。
不新增常駐 Whisper Worker 或原生函式庫整合，不更換模型、量化、beam／best-of、
翻譯上下文、完整二次校正及智慧斷句主要參數。

## 原生量測

使用既有 60／300／1800 秒 PCM，極致品質、CUDA、7B Q4、上下文、局部重辨識與完整二次校正。
各次空快取資料隔離；命中測試使用相同 DataDir、另一份同內容媒體路徑，避免直接沿用已存在 SRT。
最終原始資料在本機 `tmp/subtitle-phase4bc-20261206/checkpoints-final/`，包括十二個模組的
code.json、音訊雜湊、measurements、telemetry、完整日誌、原生 PID、checkpoint 雜湊與結果。

| PCM     | 空快取 Runner（秒） | 完整命中 Runner（秒） | 原生 ASR 呼叫／命中後 | 命中視窗 |
| ------- | ------------------: | --------------------: | --------------------- | -------: |
| 60 秒   |              20.177 |                 6.882 | 1／0                  |     5／5 |
| 300 秒  |              53.166 |                 7.952 | 1／0                  |   14／14 |
| 1800 秒 |             192.139 |                13.598 | 2／0                  |   81／81 |

1800 秒為主辨識 79 視窗加既有局部重辨識 2 視窗。原生呼叫含載入共 93.875 秒，
載入回報合計 2.169 秒；GPU 資源等待合計 0.140 秒。翻譯 43.743 秒、完整校正 36.326 秒。
階段為 inclusive，不相加當作總耗時。完整命中時翻譯 SQLite 也會重用，
因此 13.598 秒不能全部當作新增 checkpoint 策略的加速；原 v1 已有完整批次快取。
三種長度完整命中的日文／繁中 SRT 均與各自首次執行逐位元組相同。

Phase 3 的歷史長片 Runner 為 203.219 秒，Phase 4A 為 184.248 秒；此次 192.139 秒。
本階段目標是保留中斷成果，新完整性檢查與執行波動有成本，不能宣稱空快取一定更快。
不同階段程式與原生辨識輸出可能不同，歷史數值不是控制所有變因的因果 A/B。

1800 秒遙測取樣的整機 GPU 記憶體峰值為 7771 MiB、RAM 約 20.64 GiB；
包括其他程序，不能當作字幕引擎專屬用量。沒有 OOM 或無聲降級紀錄。

| 300 秒中斷測試       | 退出前保留視窗 | 恢復命中／新辨識     |    恢復 Runner（秒） |
| -------------------- | -------------: | -------------------- | -------------------: |
| 舊 v1 批次中途取消   |              0 | 尚需重新辨識 14 視窗 | 不另重跑舊版完整管線 |
| 新增量取消           |              2 | 2／12                |               49.959 |
| 父程序 os.\_exit(91) |              1 | 1／13                |               54.920 |

取消及異常退出前的 checkpoint 雜湊與恢復後逐檔相同；所有記錄的原生子程序 PID 均已回收。
取消耗時分別為舊版 7.500 秒、新版 8.766 秒；兩者觸發點分別是原生輸出出現、
驗證後 checkpoint 出現，不以這兩個時間作同時點效能 A/B。恢復仍有 VAD、載入及完整驗證成本，
少重跑一個視窗也不保證整體時間必然下降。原始碼、metadata、checkpoint-snapshot.json、
原生 PID 與日誌均保留，沒有把中斷當成成功完成字幕。

| 300 秒原生批次上限       | 實際批次／載入次數 | 原生 ASR 合計（秒） | 原生回報載入合計（秒） |
| ------------------------ | -----------------: | ------------------: | ---------------------: |
| 180（原值，14 視窗一批） |                  1 |              16.703 |                  1.035 |
| 8                        |                  2 |              19.094 |                  2.130 |
| 1                        |                 14 |              34.232 |                 15.037 |

8／1 的試驗只產生日文；表中只比較相同來源 ASR 範圍，不拿其 Runner 總時間與含翻譯管線相比。
因此保留原批次上限 180，透過增量保存改善恢復，不增加正常工作的模型載入次數。
長片原生載入合計僅約 2.2 秒，現階段不為此大改常駐 Whisper Worker。
下一階段瓶頸仍以原生 ASR 運算、翻譯及完整二次校正為主；Phase 5 尚未實作。

探索量測曾要求「獨立空快取嘗試」與「另一嘗試取消後恢復」的整份 SRT 位元一致，
此條件未通過，紀錄保留在本機 `checkpoints/`，沒有刪掉差異或把它算作驗收成功。
最終驗證改為：同一嘗試在中斷前已保存的每份 checkpoint，恢復後 SHA-256 必須完全一致，
僅對缺少的視窗推論；完整 checkpoint 重跑的 SRT 仍須位元一致。獨立嘗試的結果差異另行記錄，
不解讀為辨識準確率或等效品質證明。

官方 v1.9.1 預設 no_context=true，會清除文字歷史；CLI 仍沿用既有溫度 fallback 與原生狀態。
沒有為了通過位元比較去改 no-fallback、溫度或 beam。尚不能將觀察差異歸因單一原因。
核對依據：[官方 CLI](https://github.com/ggml-org/whisper.cpp/blob/v1.9.1/examples/cli/cli.cpp)、
[官方解碼實作](https://github.com/ggml-org/whisper.cpp/blob/v1.9.1/src/whisper.cpp)。

## 部署與回退

四個字幕模組已部署至已安裝 backend，逐檔 SHA-256 與最終來源一致，並與完整矩陣的
凍結版本吻合。部署前確認安裝版未被其他工作修改，備份原有三個模組於本機
`tmp/subtitle-phase4bc-20261206/runtime-backup/`，新增 checkpoints.py 不覆蓋既有模組。
暫停並確認 default worker 閒置後更新，由桌面監督器重啟 PID 33736 → 9936，
確認 default 佇列恢復；其他服務與共享 Ollama 未重啟。

已安裝版另以隔離 60 秒 PCM 及空快取完成原生 CUDA、日文／英文／繁中各 12 句，
兩個翻譯語言共用一次私有模型啟動，結束取得釋放回條，且在原生程序執行中保存有效 checkpoint。
相同音訊以新媒體路徑重跑，全部命中、沒有原生 Whisper 呼叫，三語 SRT 逐位元組一致。
強制令 CUDA 執行包不可用後，Auto 真正呼叫原 CPU 套件並保存通過驗證的 CPU checkpoint。
結果分別保留於本機 installed-smoke/result.json、cached-result.json、auto-cpu-result.json。

原 DSOD-060 仍為 done／100、日文及繁中各 431 句，內容 SHA-256 與 Phase 4A 收尾時相同。
沒有建立或重跑該工作。七個修改的 Python 模組編譯通過；僅修改檔案的 pre-commit 檢查通過，
不執行無關前端與全倉檢查。

本次程式改動：`subtitles/timing_evidence.py`、`checkpoints.py`、`recognition_recovery.py`、
`asr_backend.py`；離線審核／量測為 `scripts/audit_subtitle_timing.py`、
`benchmark_subtitle_checkpoints.py` 及原 `diagnose_subtitle_phases.py` 的量測準備回呼。
測試為 `test_subtitle_timing_evidence.py`、`test_subtitle_checkpoints.py`、`test_subtitle_recovery.py`。
同步更新字幕、介面、資料庫與腳本／測試說明及 AI 功能索引；沒有新遷移或前端改動。

回退 4C 時，於 worker 閒置時恢復本次 runtime-backup/recognition_recovery.py 並重啟 worker；
保留 4B 精度統計及 4A 資源調度。完整回退本次修改可一併恢復備份的 asr_backend.py、
timing_evidence.py。新增 checkpoints.py 留存不影響舊版；舊 reader 不識別新 v2 鍵，
必要時會重新辨識，不能刪除模型或正式字幕。4A 可另以 ModelLifecycle=shared 回退。

## 驗證與交付邊界

130 項直接相關測試通過，涵蓋混合精度、來源改寫、重複時間證據、音訊邊界、重新斷句，
以及活動寫入者、截斷 JSON、非有限數、內容雜湊、快取一致性、取消、只恢復未完成視窗，
和既有 CUDA／CPU／Auto、模型生命週期、翻譯與字幕管理回歸。
依使用者要求僅驗證修改與受影響範圍，不執行無關前端或全倉測試。

人工聽辨尚未完成，仍不能宣稱 CPU／CUDA 辨識準確度相等或已證明語音同步品質。

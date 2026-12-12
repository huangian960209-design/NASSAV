# 字幕 Phase 2.5／3 驗收紀錄

日期：2026-12-06。模型維持 large-v3 Q5_0、Hy-MT3 7B Q4，沿用上下文、完整校正、
beam=5、best-of=5 與智慧斷句；不執行 Phase 4／5 的翻譯或品質策略調整。

## 時間戳根因與修復

原問題視窗長 10.325 秒，原生末段 8.760–11.380 秒，超過音訊 1.055 秒。
上游 `_slice_pcm16_wav` 依實際 frame 數切片，不在輸出 WAV 額外補零；原始 JSON
在加上主影片絕對偏移前就已超界，排除應用程式絕對時間映射誤差。

[Whisper v1.9.1 原始碼](https://github.com/ggml-org/whisper.cpp/blob/v1.9.1/src/whisper.cpp)
的 `log_mel_spectrogram` 內部加入 30 秒零補齊，另外保留原始音訊長度；解碼使用預測
timestamp token 建立 segment，未使用內建 VAD 時 segment getter 直接回傳該預測。
本系統使用外部 VAD，CLI 不開啟內建 VAD。這支持「補齊上下文中的原生末段預測超界」
分類，而非 WAV 長度或應用程式映射錯誤；不把補零本身視為對白存在的證據。

修復只接受位於有效語音視窗內的末段起點、相互一致的毫秒／格式時間戳及受限超界，
將末尾收斂至實際音訊末端，再交回原解析器檢查全片段。原文、原始時間、修正原因
及估計時間軸狀態均保留；沒有逐字對齊證據時保守處理。真正超界、負值、重疊及不一致
仍拒絕並局部重試，保留其他已驗證 checkpoint，不宣稱人工確認語音同步。

三個正式故障視窗（59、133、179）均已重現並通過修復回歸。
原 DSOD-060 極致品質任務已完成，日文／繁中各 431 段；細節與修復前基準保留在
[Phase 1／2 報告](subtitle-phase12-report.md)。完整冷／接續基準另記於下方。

## CUDA 相容性與整合

使用 [官方 v1.9.1 CUDA 12.4 Windows 包](https://github.com/ggml-org/whisper.cpp/releases/tag/v1.9.1)，
archive SHA-256：`106a2030eff8998e4ef320fe72e263a78449e9040386ee27c41ea80b001b601b`。
模型 SHA-256：`d75795ecff3f83b5faa89d1900604ad8c780abd5739fae406de19f23ecd98ad1`。
CPU 包完全保留。CUDA DLL、cuBLAS、CUDA runtime 等逐檔雜湊保存在安裝回條，
模型與執行包每次任務驗證，沒有全面升級依賴或安裝其他 AI 框架。

| 執行包         | whisper.cpp | whisper-cli.exe SHA-256                                            |
| -------------- | ----------- | ------------------------------------------------------------------ |
| 原有 CPU       | 1.9.1       | `58245314fb73b30fbd0cf0542c5c172e23f02b6eb7cad7b51e792439cf5e1755` |
| 官方 CUDA 12.4 | 1.9.1       | `789fddb0f05c0c28043b3c4f3bcf15a0ae839df24292c60f90c4edb8d02a5ab5` |

在 RTX 5060 Ti（SM 12.0／8151 MiB）實測原生日誌包含 `using CUDA0 backend`，
模型 CUDA0 buffer 約 1080.58 MB，能產生完整 JSON 與 token 欄位。
官方包的編譯 ARCHS 為 500／610／700／750／800／860／890／900，不能宣稱有 sm_120
原生 cubin；相容執行與首次初始化成本以實測為準。
原始證據：[evidence.log](../../tmp/subtitle-cuda-20261206/evidence.log)。
早期功能探針曾與 CPU 基準重疊，不用其耗時推估加速倍數。

Auto 使用已驗證 CUDA，失敗時明確記錄原因並單次回退 CPU；CUDA 強制模式失敗即停止，
CPU 模式保留舊路徑。取消與原生逾時不觸發重新跑 CPU。原生程序完成後才釋放共用鎖，
再載入翻譯；已有 Ollama 模型依原 keep_alive 自然釋放，不卸載其他模型。
鎖跨 DataDir 共用，顯存不足等待最多 120 秒，Auto 可回退 CPU；不反覆載入／卸載。
事件回條保留等待時間、原生呼叫時間及原生日誌的載入時間；獨立卸載耗時無可靠 API，
記為 null，不能以程序結束推估精確卸載秒數。

Auto 可沿用同模型、同音訊且重驗通過的 CPU checkpoint，紀錄明確標成 CPU；
強制 CUDA 則拒絕 CPU 備援快取。切換模式不刪除其他有效視窗，也不把快取命中當成新推論。

## 完整基準與品質差異

CPU／CUDA 的固定 60、300、1800 秒各兩輪均完成，十二個正式對照結果 exit code 均為 0。
每組 PCM SHA-256 與品質／翻譯／上下文／完整校正設定均一致。CPU 短樣本另在 GPU
探針結束後序列重測，排除早期重疊測量的耗時；原始重疊資料仍保留，不納入下表。

| 樣本／次序   | CPU 總秒數 | CUDA 總秒數 | 總加速倍數 |
| ------------ | ---------: | ----------: | ---------: |
| 60 秒 cold   |     81.371 |      16.253 |       5.01 |
| 60 秒 warm   |     81.780 |      69.177 |       1.18 |
| 300 秒 cold  |    259.020 |      98.423 |       2.63 |
| 300 秒 warm  |    256.027 |      98.276 |       2.61 |
| 1800 秒 cold |   1425.158 |     203.219 |       7.01 |
| 1800 秒 warm |   1354.894 |     202.592 |       6.69 |

總時間從既有模型與固定 PCM 開始，包含音訊處理、辨識、分段、翻譯、完整校正、
等待及輸出；原影片擷取固定樣本另計。每輪側車與可寫快取獨立，未用 SQLite 命中冒充推論。
cold／warm 只代表先後次序，實際 Ollama 駐留另存回條；不強制卸載或改 keep_alive。
例如 60 秒 warm 有 53.828 秒在等待顯存，不能只拿原生 ASR 的 3.884 秒宣稱整體同等加速。

30 分鐘首輪的階段對照如下，函式含巢狀時間不可相加：

| 階段                       | CPU 秒數 | CUDA 秒數 |
| -------------------------- | -------: | --------: |
| ASR 含 VAD、等待與局部辨識 | 1338.108 |   122.276 |
| 原生 ASR 呼叫（含載入）    | 1332.123 |    66.513 |
| 翻譯                       |   45.233 |    42.035 |
| 完整二次校正               |   37.994 |    34.649 |
| GPU 資源等待（已含在 ASR） |        0 |    49.563 |

原生 ASR 呼叫加速 20.03 倍，完整流程為 7.01 倍；兩者不可混用。
CUDA 各輪整機顯存峰值為 6954–7419 MiB，不是單一 ASR 程序的顯存。

### 品質差異與人工抽查

以下為當時測量版本的結果。後續已修復「局部改寫造成整片段落回退」：只降級實際改寫
或證據不足的區間，其他原生 token 保留，見 [字幕設計](subtitles.md)。原始效能資料不重寫，
新分段結果可能不同，本次逐段證據修復未重新測量整套效能。

同一 backend 兩輪日文文字（忽略空白）均一致；跨 backend 則不完全相同。
60 秒皆為 12 段且文字一致；300 秒 CPU／CUDA 為 87／71 段；1800 秒為 252／220 段。
段數不同不能直接解讀為漏掉對白，差異可能同時涉及辨識、局部修正及既有分段規則。

CPU 長片有 16 段缺少足夠 token 對齊證據；CUDA 長片修正 1 處局部辨識後，依既有
來源一致性規則保守採用全片 `segment-only`（220 段），未宣稱逐字精確對齊，也未為
追求速度修改智慧斷句核心。音訊長度檢查皆通過，仍有長句、閱讀速度及行寬軟性提示。
因此不能將本次加速解讀成已證實相同辨識準確率或相同同步品質。

完整文字／時間差異、模型等待與階段指標見
[comparison.json](../../tmp/subtitle-cuda-20261206/comparison.json)。
其中序列相似度只描述兩份輸出差異，沒有人工參考，不是辨識準確率、CER 或同步誤差。
人工抽查樣本保留原始固定 PCM 時間，原影片需再加 60 秒；音訊片段起點見同名 JSON：

- 60 秒：[音訊](../../tmp/subtitle-cuda-20261206/review/60-cold.wav)、[CPU／CUDA 節錄](../../tmp/subtitle-cuda-20261206/review/60-cold.json)。
- 300 秒：[音訊](../../tmp/subtitle-cuda-20261206/review/300-cold.wav)、[CPU／CUDA 節錄](../../tmp/subtitle-cuda-20261206/review/300-cold.json)。
- 1800 秒：[音訊](../../tmp/subtitle-cuda-20261206/review/1800-cold.wav)、[CPU／CUDA 節錄](../../tmp/subtitle-cuda-20261206/review/1800-cold.json)。

原始資料與摘要：
[CPU 短樣本](../../tmp/subtitle-cpu-short-serial-20261206/summary.json)、
[CPU 長片](../../tmp/subtitle-cpu-fixed-20261206/summary.json)、
[CUDA 六輪](../../tmp/subtitle-cuda-benchmark-20261206/summary.json)。
CPU 長片目錄中的早期短樣本不作效能比較，正式選用路徑逐輪記於 comparison.json。

## 故障回歸與部署驗證

原第 59／133／179 號視窗均已在 CUDA 通過，合法末尾分別為 10.325／20.140／1.770 秒。
第 179 號初次時間戳仍異常，僅對該視窗原模型重試後成功，其餘視窗未重跑、沒有回退 CPU。
完整 JSON 與證據見 [GPU 視窗回歸](../../tmp/subtitle-cuda-20261206/gpu-faults/result.json)。

102 項相關後端測試、12 項前端測試通過，前端建置及修改檔案的 ESLint、compileall、
pre-commit 通過；後續診斷收尾另以 15 項相關測試確認。依本次要求只驗證改動範圍。
安裝器以實際推論驗證後安裝獨立 CUDA 包，見
[安裝回條](../../tmp/subtitle-cuda-20261206/installed-validation/Release/nassav-cuda.json)。

正式橋接與面板資產已套用，default worker 在閒置時暫停消費、重啟並確認恢復 default
佇列，預設模式為 Auto。部署檔 SHA-256 與來源逐檔一致；不需要新資料庫遷移。
安裝版另實測 CUDA 生成（12 段日文及繁中）、強制 CUDA 不可用時停止、Auto 真正以
CPU 推論及無語音回條，四個情境全數通過，見
[安裝版驗證](../../tmp/subtitle-cuda-20261206/installed-smoke/result.json)。
原 DSOD-060 任務仍為 done／100%，日文、繁中各 431 段；本次基準與安裝煙測沒有覆寫它。
頁面重新載入後顯示新的運算紀錄與等待提示。

改動位於 `subtitles/asr_backend.py`、`engine.py`、`runner.py`、`recognition_recovery.py`、
`service.py`、設定模板、CUDA 安裝／效能腳本及 `SubtitlePanel.vue`／進度標籤。
部署雜湊見 [deployed-source.json](../../tmp/subtitle-cuda-20261206/deployed-source.json)，
更新前已存在的橋接檔保留於 `tmp/subtitle-cuda-20261206/runtime-backup/`。

## 回退與限制

設定 `Subtitles.ASRBackend: cpu` 後重啟 API／worker 即回退；保留模型、CPU／CUDA
資產及使用者字幕。安裝器拒絕覆蓋已存在 CUDA 目錄，見 [腳本說明](../scripts/README.md)。
面板新增的運算紀錄含歷史 checkpoint 來源，不代表每次都啟動推論。

GPU telemetry 為整機值，不能冒充單一程序的專用／共享顯存；外部不合作的 GPU 程序
仍可能搶占資源。人工對白、同步與翻譯品質抽查仍需使用原始音訊與差異樣本。

新的瓶頸是短任務等待模型自然釋放（約 49–55 秒），以及長片的翻譯／完整校正
（首輪約 76.7 秒）與 GPU ASR（約 66.5 秒）。本次未調整翻譯併發、Prompt、上下文、
keep_alive 或分段核心。checkpoint 仍在原生批次完成、通過解析後發布；中途取消尚未
發布的該批視窗仍可能重跑，其他有效 checkpoint 保留。更細的中斷保存、ASR 常駐及
Phase 4／5 的吞吐優化沒有提前執行。

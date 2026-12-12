# 调试和测试接口文档

## 觀看洞察驗證

`uv run pytest tests/test_video_insights.py -v` 驗證去重、倍速、重播／覆蓋分離、
清除世代、X 片段收藏、年度快照及存取控制。
前端 `node --test tests/insights.test.js` 驗證播放、緩衝、跳轉、隱私及重試。
入口 `/insights`，先套用 `0035_video_insights` 遷移；詳見 [設計說明](video-insights.md)。

## MCP 基礎串接

新增獨立 `/mcp` 服務與六個唯讀工具。離線驗證：
`uv run --extra mcp pytest tests/test_mcp_library.py -v`。
包含未授權 401、Host 421、Origin 403、16 KiB 本體限制、
資料投影及官方 Client 新舊協議呼叫。
部署與 Grok 帳號驗收步驟見 [MCP 串接](mcp-connector.md)。
本階段未建立公開連線或執行正式資料工具呼叫。
驗證結果：UTF-8 環境完整後端 503 通過、14 略過；最後補上的分頁深度
邊界案例另行驗證，MCP 專屬測試共 32 通過。Pyright 零錯誤，新增 Python
檔案 Ruff 與格式檢查通過。依使用者指示暫不執行 pre-commit。

## 桌面维护检查（2026-12-04）

本轮 `pre-commit run -a` 已全通过，包含后端编译、Pyright、前端 201 项测试、构建及 ESLint。
最终完整后端验证：472 项通过、14 项略过，包含全部串流测试；无失败项。
实际桌面副本已同步并重载 API、scrape 和 download worker；确认三者闲置后重载。
可用案例 FC2-PPV-4992580 的详情验证及播放清单解析成功，停用案例保留明确的 410 原因。

后续修复：完整 Pyright 扫描原有 474 项（包括先前未统计的未追踪模块）。
补齐开发依赖 django-stubs 与动态 ID／反向关联类型，并修正输入边界后，
保持原检查等级及范围，目前为 0 错误、0 警告。
串流停滞堆栈位于 Windows 创建事件循环的 socketpair/accept；允许本机 socket 后，
串流及 X 影片库 30 项测试通过，不需取消大档案惰性读取。
前端补齐主题变量、减少透明效果／动态效果的回退、平板首屏标记与触碰反馈初始化，
201 项前端测试通过；桌面现有前端已含这些功能，本轮补齐原始码。

来源诊断复现 FC2-PPV-2976797 的 CDN HTTP 403：XML Code 为 UserDisable，
主清单与页面提供的备选画质均相同。此为上游停用，现以来源内部 410 错误传递，
API 告知媒体被停用，不当成 Cookie 问题重试。详页验证改用 HTML 解析器，
不依赖 meta 属性顺序，仍检查正确番号及播放器清单；增加无语言前缀候选 URL。
MissAV 列表与外部演员／分类适配器接上既有接口和缓存，保留域名限制。

以下为前一轮检查的历史记录，最终结果以后续完整验证为准。

本次恢复播放进度／跨设备旧样本处理、演员资料与头像编辑、演员筛选与姓名候选、
清单接口；修正未评分筛选、无效厂商参数与直向清单锚点定位。桌面运行副本同步后，
正式资料的演员 profile、facets、清单、membership、已下载定位接口均返回 200。

开发检查改为跨平台 Node 入口，Windows 不再依赖 WSL Bash；修复依赖构建许可占位值，
补齐 TypeScript ESLint 解析器与测试直接引用的 PostCSS。测试缓存使用独立 LocMemCache，
避免 `cache.clear()` 清除桌面 Redis。

仍待处理：

- 前端 201 项测试中 197 项通过，4 项涉及主题设计变量、按钮渐变、平板首屏标记、触碰反馈。
- 全仓 pyright 仍有 302 项错误；编译、前端构建、ESLint、YAML 检查已能实际执行并通过。
- 视频串流测试在 Windows 中停滞，单独运行亦未结束；本次中止该跑测，不代表串流验证通过。
- 完整后端跑测未完成；已观察到 MissAV 外部演员列表、共享 Cookie 版本刷新等失败，尚待独立定位。
- 桌面日志显示配置的 `qwen2.5:7b` 未安装，翻译器不可用；未自动替换使用者选择的模型。
- 来源抓取仍出现 HTTP 403 与页面不符；不能据本机接口恢复推断所有外部站点可用。

本文档描述仅在开发/调试模式下可用的特殊接口。这些接口用于测试和开发，不应在生产环境中使用。

---

## 浏览器抓取验证

`uv run python manage.py backfill_missav_metadata --avid FC2-PPV-5015275`
预览已保存详情 HTML 可补齐的字段；加 `--apply` 才写入。可重复 `--avid` 指定多个资源。
命令不访问外站，只补空字段与空关联，保留手动覆盖、既有制作信息、串流地址和翻译状态；
重复执行不会重复建立类别或厂商。使用目标部署的数据库、配置及 `COVER_DIR` 环境运行。

固定版本 Byparr 的 Docker 启动与日志命令见 [`scripts/README.md`](../scripts/README.md)。离线契约和 Source 回归由普通 pytest 执行；在线探测需要 `BROWSER_FETCH_EXTERNAL=1`，并设置当前有效的 `BROWSER_FETCH_MISSAV_URL`、`BROWSER_FETCH_MISSAV_AVID`、`BROWSER_FETCH_JABLE_URL`、`BROWSER_FETCH_JABLE_AVID`。具体命令见 [`tests/README.md`](../tests/README.md)。在线探测只读取目标页面，不写生产数据库。`/health` 依赖外部 Google 访问，不能单独作为本地服务可用性判断。

## 模拟下载接口

### 概述

模拟下载接口允许在不实际下载视频的情况下测试完整的下载流程，包括任务队列、进度更新、WebSocket 通知等功能。

### 启用条件

- **必须在 DEBUG 模式下**：在 `django_backend/.env` 文件中设置 `DEBUG=True`
- 非 DEBUG 模式下调用此接口会返回 `403 Forbidden` 错误

### 端点信息

```bash
POST /nassav/api/downloads/mock/{avid}
```

### 请求参数

**路径参数：**

| 参数 | 类型   | 必填 | 说明                            |
| ---- | ------ | ---- | ------------------------------- |
| avid | string | 是   | 资源 AVID（必须在数据库中存在） |

**请求体（JSON，可选）：**

| 参数     | 类型    | 必填 | 默认值 | 说明                                |
| -------- | ------- | ---- | ------ | ----------------------------------- |
| duration | integer | 否   | 30     | 模拟下载持续时间（秒），范围：1-300 |

### 请求示例

**基本请求（使用默认 30 秒）：**

```bash
curl -X POST http://localhost:8000/nassav/api/downloads/mock/SSIS-465 \
  -H "Content-Type: application/json"
```

**指定持续时间：**

```bash
curl -X POST http://localhost:8000/nassav/api/downloads/mock/SSIS-465 \
  -H "Content-Type: application/json" \
  -d '{
    "duration": 60
  }'
```

**JavaScript 示例：**

```javascript
// 使用默认 30 秒
fetch('/nassav/api/downloads/mock/SSIS-465', {
  method: 'POST',
  headers: {
    'Content-Type': 'application/json',
  },
})
  .then((response) => response.json())
  .then((data) => console.log(data))

// 指定持续时间
fetch('/nassav/api/downloads/mock/SSIS-465', {
  method: 'POST',
  headers: {
    'Content-Type': 'application/json',
  },
  body: JSON.stringify({
    duration: 45,
  }),
})
  .then((response) => response.json())
  .then((data) => console.log(data))
```

### 响应格式

**成功响应（202 Accepted）：**

```json
{
  "code": 202,
  "message": "模拟下载任务已提交",
  "data": {
    "avid": "SSIS-465",
    "task_id": "abc-123-def-456",
    "status": "pending",
    "duration": 30,
    "mock": true
  }
}
```

**错误响应示例：**

| HTTP 状态码 | Code | 说明             | 示例                                                                    |
| ----------- | ---- | ---------------- | ----------------------------------------------------------------------- |
| 403         | 403  | DEBUG 模式未启用 | `{"code": 403, "message": "此接口仅在 DEBUG 模式下可用", "data": null}` |
| 404         | 404  | 资源不存在       | `{"code": 404, "message": "SSIS-465 的元数据不存在", "data": null}`     |
| 409         | 409  | 任务已存在       | `{"code": 409, "message": "下载任务已存在", "data": null}`              |
| 400         | 400  | 参数错误         | `{"code": 400, "message": "持续时间必须在 1-300 秒之间", "data": null}` |
| 500         | 500  | 服务器错误       | `{"code": 500, "message": "提交失败: ...", "data": null}`               |

### 功能特性

1. **完整模拟真实下载流程**
   - 任务提交和队列管理
   - 任务锁和去重检查
   - 进度更新（每秒更新一次）
   - WebSocket 实时通知
   - 任务完成/失败通知

2. **进度更新**
   - 百分比从 0% 到 100% 线性递增
   - 模拟下载速度（MB/s）
   - 可通过 WebSocket 或轮询接口获取实时进度

3. **不产生副作用**
   - 不下载任何实际文件
   - 不修改数据库中的 `file_exists` 字段
   - 任务完成后自动清理进度和锁

### 监控进度

模拟下载任务提交后，可以通过以下方式监控进度：

#### 1. WebSocket 实时通知

连接到 WebSocket：

```javascript
const ws = new WebSocket('ws://localhost:8000/ws/tasks/')

ws.onmessage = (event) => {
  const data = JSON.parse(event.data)

  if (data.type === 'task_started') {
    console.log('任务开始:', data.data)
  }

  if (data.type === 'progress_update') {
    console.log('进度更新:', data.data.progress)
    // { percent: 50.0, speed: "50.0 MB/s" }
  }

  if (data.type === 'task_completed') {
    console.log('任务完成:', data.data)
  }

  if (data.type === 'task_failed') {
    console.log('任务失败:', data.data)
  }
}
```

#### 2. 轮询队列状态

```bash
curl http://localhost:8000/nassav/api/tasks/queue/status
```

响应包含活跃任务的进度信息：

```json
{
  "code": 200,
  "message": "success",
  "data": {
    "active_tasks": [
      {
        "task_id": "abc-123-def",
        "avid": "SSIS-465",
        "state": "STARTED",
        "progress": {
          "percent": 45.5,
          "speed": "46.0 MB/s"
        }
      }
    ],
    "pending_tasks": [],
    "active_count": 1,
    "pending_count": 0
  }
}
```

### 使用场景

1. **前端开发和测试**
   - 测试下载按钮和进度条UI
   - 测试 WebSocket 连接和消息处理
   - 测试任务队列显示

2. **后端集成测试**
   - 验证任务队列机制
   - 测试并发任务处理
   - 验证去重逻辑

3. **性能测试**
   - 测试多任务并发
   - 测试 WebSocket 性能
   - 测试 Redis 队列性能

### 配置示例

**启用 DEBUG 模式：**

创建或编辑 `django_backend/.env`：

```bash
# 开发环境配置
DEBUG=True
SECRET_KEY=your-development-secret-key
ALLOWED_HOSTS=localhost,127.0.0.1
```

**禁用 DEBUG 模式（生产环境）：**

```bash
# 生产环境配置
DEBUG=False
SECRET_KEY=your-strong-production-secret-key
ALLOWED_HOSTS=yourdomain.com,www.yourdomain.com
```

### 注意事项

⚠️ **重要提示：**

1. **仅用于开发/测试**：此接口不应在生产环境中启用
2. **资源必须存在**：只能使用数据库中已存在的 AVID
3. **不产生实际文件**：模拟任务不会创建任何视频文件
4. **遵守任务队列规则**：模拟任务同样受队列和锁的限制
5. **时长限制**：最长 300 秒，防止长时间占用队列

### 与真实下载的对比

| 特性             | 模拟下载          | 真实下载     |
| ---------------- | ----------------- | ------------ |
| 是否下载文件     | ❌ 否             | ✅ 是        |
| 更新进度         | ✅ 是             | ✅ 是        |
| WebSocket 通知   | ✅ 是             | ✅ 是        |
| 任务队列         | ✅ 是             | ✅ 是        |
| 去重检查         | ✅ 是             | ✅ 是        |
| 更新 file_exists | ❌ 否             | ✅ 是        |
| 持续时间         | 自定义（1-300秒） | 实际下载时间 |
| 需要资源存在     | ✅ 是             | ✅ 是        |

### 故障排查

### 问题：返回 403 错误

- 检查 `.env` 文件中 `DEBUG=True`
- 重启 Django 服务器以加载新配置

### 问题：返回 404 错误

- 确认 AVID 在数据库中存在
- 可以先调用 `POST /nassav/api/resource` 添加资源

### 问题：返回 409 错误

- 该 AVID 的任务已在队列中
- 等待当前任务完成或使用不同的 AVID

### 问题：进度不更新

- 检查 `uv run nassav-worker-download` 是否运行；资源抓取还需 `uv run nassav-worker-scrape`，翻译和默认任务需 `uv run nassav-worker-default`
- 检查 Redis 服务是否正常
- 查看 Celery Worker 日志

---

## 其他调试功能

### 待添加

未来可能添加的其他调试接口：

- 模拟元数据刮削接口
- 批量数据生成接口
- 缓存清理接口
- 任务队列重置接口

---

**文档更新日期：** 2026-01-02

## 异步资源任务本地验证

使用 `POST /nassav/api/resource/jobs` 提交后，先记录返回的 `task_id` 和 `status_token`，再以 `X-Resource-Job-Token` 请求 `GET /nassav/api/resource/jobs/{task_id}`。`queued` 表示已入队，只有 `succeeded` 才代表数据库资源已写入。当前后端尚未切换前端入口；旧资源接口继续同步执行。运行任务需要独立的 `scrape` worker，启动命令见 [后端 README](../README.md)。离线测试命令见 [测试说明](../tests/README.md)。

## 照片庫驗證補充

`uv run pytest tests/test_photo_library.py -q` 使用暫存資源目錄與測試資料庫，驗證
登入、非法檔案、去重、三尺寸縮圖、搜尋／標籤／相簿、瀏覽紀錄、分頁及刪除保留來源。
測試不掃描正式下載目錄；構建與測試不套用正式資料庫遷移。

## 字幕驗證

`test_subtitle_entities.py`：敬稱候選排除、影片詞庫隔離、穩定 ID／色彩、revision 與輸入驗證。
前端 `subtitle-entities.test.js`：確認後著色、敬稱白色、同名衝突、跨語言相同 ID、關閉與統一色。

`uv run pytest tests/test_subtitle_timing_evidence.py tests/test_subtitle_segmentation.py -q`
驗證局部改寫只降級對應區間、跨時段重複對白不混用、完整 token 邊界與文字保留、
毫秒浮點誤差、顯示標點、無效／重複證據，以及原始證據與新快取統計保留。

`uv run pytest tests/test_subtitle_asr_backend.py tests/test_subtitle_recovery.py -q`
驗證 CUDA 回條／模型校驗、顯存不足、靜默 CPU 偵測、一次備援、取消與原生逾時不重跑，
以及 GPU 鎖釋放與 CPU/CUDA checkpoint 隔離。使用替身，不下載模型、不要求 GPU。
真實 GPU 證據另用 `scripts/setup_whisper_cuda.py` 與隔離效能探針產生。

字幕 presentation 測試包含每行首尾逗號、短句停頓與重複標點；前端 subtitles 測試
斷言原生 cue 的 positionAlign=center。這些不等同於實際全螢幕 1 CSS pixel 的視覺量測。

`test_subtitle_presentation.py` 驗證句號清理、小數／網址／縮寫保護、詞界換行與時間不變；
`test_subtitle_segmentation.py` 驗證無時間快取的文字後製與還原。前端 subtitles 測試
驗證 cue 寬度設定不修改文字或時間。真實全螢幕與平台字型效果仍需人工檢查。

`test_subtitle_recognition.py` 包含 10.325 秒音訊卻回傳 11.380 秒末尾的回歸案例，
驗證只修正受限尾界，保留原文與原始時間證據；真正非法資料仍交由完整驗證拒絕。

`uv run pytest tests/test_subtitle_recovery.py tests/test_subtitle_recognition.py tests/test_subtitles.py -q`
覆蓋異常視窗單次重試、有效快取復用／失效、取消、持續無效時間戳拒絕及錯誤訊息去除私人路徑。

`test_subtitle_segmentation.py` 另驗證快取後製與還原、多語言映射不足時整批拒絕，
以及 realign／optimize 不回退到 ASR。前端 subtitle-progress 測試驗證任務專屬階段。

`uv run pytest tests/test_subtitle_segmentation.py -q` 驗證非均分時間、停頓、來源完整性、
設定驗證、時間軸錯誤、原生資料保存、快取重分段、手動字幕保護及取消。
不下載模型或讀取真實影片，不能取代人工語音同步與新舊字幕品質比較。

`uv run pytest tests/test_subtitles.py -q` 使用隔離媒體／資料庫與替代引擎，
驗證時間軸、SRT 匯入保護、路徑與登入邊界、工作去重、取消與中斷復原。
`uv run python nassav/subtitles/runner.py --probe` 必須改由設定的字幕 Python 執行，
用來確認獨立引擎可載入；不下載模型、不讀取真實影片。

## 儲存位置驗證

使用測試目錄執行 test_storage_paths.py，驗證目錄白名單、絕對路徑、待重啟設定及字幕舊路徑相容。正式設定頁只儲存位置，不搬移檔案。

## 人物詞庫刪除與排除驗證

限範圍回歸：`uv run pytest tests/test_subtitle_entities.py tests/test_subtitles.py::test_entities_api_saves_deletion_exclusion_and_rejects_stale_revision -q`。
測試使用獨立暫存詞庫與模型替身，涵蓋每影片排除、再次辨識、解除排除、revision 衝突、原子寫入失敗、
舊資料相容及並行寫入；不下載模型、不修改正式影片與字幕。

照片測試必須同時隔離 PHOTO_DIR、RESOURCE_DIR、VIDEO_DIR、XVIDEO_DIR；PHOTO_DIR 可由儲存設定獨立指定，只覆寫 RESOURCE_DIR 無法保證隔離。照片測試 fixture 會檢查實際儲存路徑位於 tmp_path。

照片掃描排除 PHOTO_DIR 內的原圖與生成縮圖，僅保留 PHOTO_DIR/sources 為可匯入來源，避免自我匯入造成副本連鎖增長。

掃描排除修正：不再排除 PHOTO_DIR 的整個資料夾或自訂相簿子目錄；改為只排除根目錄的系統 UUID 原圖／縮圖命名，並將 PHOTO_DIR 納入來源，以支援直接放入的照片。

照片前端掃描自動接續 more=true 的批次（單次最多 100 批），累計顯示匯入／重複／失敗數；遇到只有 IO 失敗的批次停止，避免重試迴圈。來源新增 .jfif JPEG 副檔名支援。

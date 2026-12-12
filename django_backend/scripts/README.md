# Scripts 目录说明

## 觀看洞察維護

`uv run python manage.py prune_analytics` 無額外參數，更新累積成就並清理到期原始事件。
聚合、工作階段與快照保留。Celery Beat 已安排每日 03:45 執行同一邏輯。
詳見 [觀看洞察](../doc/video-insights.md)。

## 分类繁简关联修复

`uv run python manage.py normalize_genre_links --avid CODE` 预览指定作品；
可重复 `--avid`，或用 `--source MissAV` 选择来源，`--apply` 才写入。
复用既有繁体 ID；仅有简体分类时保留 ID 并改名，因此共用此分类的作品也会显示
正规化名称。修复作品关联和 metadata.genres，不删除分类或来源映射，不改个人备注。
不同来源译法不会自动当成同义词合并。后端依赖 `opencc-python-reimplemented`，
打包时须从更新后的 `pyproject.toml` / `uv.lock` 同步运行环境。

## 演员别名关联修复

`uv run python manage.py repair_actor_links --avid FTHTD-247` 预览指定作品的演员关联。
加 `--apply` 才写入；可重复传 `--avid`。仅在括号内外别名、中文名或来源映射明确
且唯一匹配时改用既有演员，不按相似读音合并，也不删除旧演员档案或覆盖个人资料。
没有作品的旧档案不会出现在演员列表中。

本目录包含维护、数据重建和文档生成脚本。各入口的保留理由与历史脚本处置见[脚本清单](../doc/script-inventory.md)。

## Byparr 固定版本部署

`byparr/compose.yaml` 将已验证的 `3.0.4` 镜像固定到 digest，监听宿主机
`127.0.0.1:8192`。Django 在同机宿主机运行时使用这个地址。当前试验记录见
[`doc/byparr-trial-results.md`](../doc/byparr-trial-results.md)。

```bash
cd django_backend/scripts/byparr
# 浏览器代理使用 django_backend/config/config.yaml 的 Proxy.Enable/url
docker compose config
docker compose up -d
docker compose logs --tail=100 byparr
docker compose down
```

`Proxy.url` 写宿主机可用的代理地址即可；Django 向 Byparr 发送请求时会把本机回环地址换为容器可用的 `host.docker.internal`，并单独传递代理认证。需确认代理允许来自容器的连接。只有独立调用 Byparr、且没有 Django 请求头时，才需要在未纳入 Git 的 `.env` 中设置 `BYPARR_PROXY_SERVER` 作为默认值。修改项目代理配置后重启 Django API 和 scrape worker。启动前检查 8192 端口是否已被占用；如有旧试验容器，先停止该试验容器再启动 Compose。

## ⚠️ 重要字段变更说明

**AVResource 标题字段已重命名**（2024）:

| 旧字段名           | 新字段名           | 说明                            |
| ------------------ | ------------------ | ------------------------------- |
| `title`            | `original_title`   | Scraper 获取的原文标题（日语）  |
| `source_title`     | `source_title`     | Source 获取的备用标题（无变化） |
| `translated_title` | `translated_title` | 翻译后的标题（中文，无变化）    |

**影响范围**:

- ✅ `fix_avid_prefix_titles.py` - 已更新
- ✅ `batch_translate.py` - 已更新
- ✅ `update_metadata_from_javbus.py` - 已更新

**编写新脚本时请注意**:

- 使用 `resource.original_title` 而非 `resource.title`
- 查询条件应使用 `original_title__isnull` 而非 `title__isnull`

## 📋 脚本分类

### 🔧 常用维护脚本

#### batch_translate.py

批量翻译资源标题；异步模式需启动 `uv run nassav-worker-default` 监听默认队列。

```bash
# 翻译所有待翻译的资源
uv run python scripts/batch_translate.py

# 限制翻译数量
uv run python scripts/batch_translate.py --limit 10

# 同步模式（不使用 Celery）
uv run python scripts/batch_translate.py --sync

# 查看状态统计
uv run python scripts/batch_translate.py --status
```

#### update_metadata_from_javbus.py

从 Javbus 更新资源元数据

```bash
# 更新所有资源
uv run python scripts/update_metadata_from_javbus.py

# 只更新指定 AVID
uv run python scripts/update_metadata_from_javbus.py --avid ABC-123

# 预览模式
uv run python scripts/update_metadata_from_javbus.py --dry-run

# 强制更新所有字段
uv run python scripts/update_metadata_from_javbus.py --force
```

#### fix_avid_prefix_titles.py

修复以 AVID 开头的错误标题

```bash
# 列出问题资源
uv run python scripts/fix_avid_prefix_titles.py --list-only

# 预览修复
uv run python scripts/fix_avid_prefix_titles.py

# 实际执行修复
uv run python scripts/fix_avid_prefix_titles.py --execute
```

#### fix_actor_names.py

修复数据库中被截断的演员名称

```bash
# 显示统计信息
uv run python scripts/fix_actor_names.py --stats

# 预览模式（不实际修改）
uv run python scripts/fix_actor_names.py --dry-run

# 实际执行修复
uv run python scripts/fix_actor_names.py

# 只修复指定的 AVID
uv run python scripts/fix_actor_names.py --avid ABC-001

# 批量修复多个 AVID
uv run python scripts/fix_actor_names.py --avids ABC-001 DEF-002 GHI-003

# 限制处理数量
uv run python scripts/fix_actor_names.py --limit 10

# 详细输出模式
uv run python scripts/fix_actor_names.py --verbose
```

#### fix_durations.py

修复视频时长字段

```bash
# 预览模式
uv run python scripts/fix_durations.py --dry-run

# 实际执行修复
uv run python scripts/fix_durations.py --apply

# 限制处理数量
uv run python scripts/fix_durations.py --apply --limit 100
```

#### populate_media_fields.py

从磁盘文件填充媒体字段

```bash
# 预览模式
uv run python scripts/populate_media_fields.py

# 实际执行
uv run python scripts/populate_media_fields.py --apply

# 强制覆盖现有值
uv run python scripts/populate_media_fields.py --apply --force
```

#### cleanup_unused_genres.py

清理未使用的类别

```bash
# 查看统计信息
uv run python scripts/cleanup_unused_genres.py --stats

# 预览将要删除的类别
uv run python scripts/cleanup_unused_genres.py --dry-run

# 实际执行删除
uv run python scripts/cleanup_unused_genres.py --execute

# 导出类别列表
uv run python scripts/cleanup_unused_genres.py --dry-run --export unused_genres.json
```

**注意**: 删除操作不可逆，建议先备份数据库

#### backfill_actor_avatars.py

为现有演员批量获取头像

```bash
# 为所有演员获取头像
uv run python scripts/backfill_actor_avatars.py

# 限制处理数量（测试）
uv run python scripts/backfill_actor_avatars.py --limit 10

# 预览模式（不实际修改）
uv run python scripts/backfill_actor_avatars.py --dry-run

# 调整延迟时间
uv run python scripts/backfill_actor_avatars.py --delay 0.5

# 显示详细日志
uv run python scripts/backfill_actor_avatars.py --verbose
```

**功能说明**:

- 自动从Javbus获取演员头像URL
- 下载头像图片到 `resource/avatar/` 目录
- 按作品数倒序处理（优先处理热门演员）
- 支持断点续传（已有头像的演员自动跳过）

#### backfill_jable_actor_mappings.py

通过演员已有的 Jable 作品页，回填 `ActorSourceMapping` 中的 Jable 模型名和 slug

```bash
# 预览前 10 个演员
uv run python scripts/backfill_jable_actor_mappings.py --dry-run --limit 10

# 实际执行回填
uv run python scripts/backfill_jable_actor_mappings.py

# 开启详细日志
uv run python scripts/backfill_jable_actor_mappings.py --verbose --limit 20

# 冲突时跳过（on conflict do nothing）
uv run python scripts/backfill_jable_actor_mappings.py --skip-existing

# 允许仅凭单候选 fallback 回填
uv run python scripts/backfill_jable_actor_mappings.py --allow-single-fallback
```

**功能说明**:

- 默认只处理已有 Jable 作品、且尚未建立 Jable mapping 的演员
- 启动时会打印缺口概览，区分“可由本脚本处理”和“没有 Jable 作品因而无法处理”
- 从作品页 `.models a.model` 解析 `source_actor_name` 和 `source_actor_slug`
- 通过本地演员名及括号别名匹配正确的 Jable model
- 默认不会因为“页面上只有一个 model”就盲目落库；如确需这样做，可显式传 `--allow-single-fallback`
- 支持 dry-run 预览，不会修改数据库
- 支持 `--skip-existing`，当 slug 已绑定到其他演员时直接跳过

#### sync_recommendation_actor_mappings.py

基于推荐历史中的 `RecommendationItem`，离线同步 Jable 演员映射

```bash
# 同步最近 100 个推荐结果
uv run python scripts/sync_recommendation_actor_mappings.py

# 仅同步最近 20 个推荐结果
uv run python scripts/sync_recommendation_actor_mappings.py --limit 20

# 输出详细日志
uv run python scripts/sync_recommendation_actor_mappings.py --verbose
```

**功能说明**:

- 从最近的推荐结果中提取去重后的 Jable `avid`
- 对每个 `avid` 做 JavBus + Jable 双源对齐
- 自动补写缺失的 `ActorSourceMapping`
- 适合作为 cron / 定时任务执行，不阻塞推荐接口

#### export_jable_home_tags.py

抓取 Jable 首页中的标签和分类链接，并导出到本地临时 JSON 文件

```bash
# 使用默认临时文件输出
uv run python scripts/export_jable_home_tags.py

# 指定输出路径
uv run python scripts/export_jable_home_tags.py --output /tmp/jable-tags.json

# 查看详细日志
uv run python scripts/export_jable_home_tags.py --verbose
```

**功能说明**:

- 访问 `https://jable.tv/` 首页
- 解析首页中指向 `/tags/...` 和 `/categories/...` 的链接
- 将 `name`、`url`、`kind` 导出到 JSON 文件，默认路径为 `/tmp/nassav_jable_home_tags.json`

#### match_local_genres_to_jable_tags.py

读取本地 `Genre` 和已导出的 Jable 首页标签，生成类别到 Jable 标签的匹配建议

```bash
# 使用默认输入输出
uv run python scripts/match_local_genres_to_jable_tags.py

# 指定输入与输出
uv run python scripts/match_local_genres_to_jable_tags.py --input /tmp/jable-tags.json --output /tmp/jable-genre-matches.json

# 调整阈值和候选数
uv run python scripts/match_local_genres_to_jable_tags.py --min-score 0.72 --candidate-limit 3
```

**功能说明**:

- 从数据库读取当前资源库中的 `Genre`
- 读取 `export_jable_home_tags.py` 生成的标签 JSON
- 基于精确匹配、规范化匹配和字符串相似度，给出每个类别的最佳候选和备选列表
- 输出 JSON 默认路径为 `/tmp/nassav_jable_genre_tag_matches.json`

#### import_jable_genre_mappings.py

读取人工整理的 Jable 类别映射 YAML，并将 `high` / `medium` 置信度项写入 `GenreSourceMapping`

```bash
# 仓库未附带人工映射文件，需明确指定实际文件
uv run python scripts/import_jable_genre_mappings.py --input /path/to/jable_genre_manual_matches.yaml

# 仅预览
uv run python scripts/import_jable_genre_mappings.py --input /path/to/jable_genre_manual_matches.yaml --dry-run

```

**功能说明**:

- 读取用户通过 `--input` 提供的人工审核映射文件；仓库不附带默认 YAML
- 仅导入 `confidence in {"high", "medium"}` 的条目
- 通过 `update_or_create` 写入 `GenreSourceMapping(source_name="jable")`
- 自动跳过 `low` 置信度项和数据库中不存在的本地类别
- 自动清理 `jable_name` 中类似 `1234 部影片` 的尾部计数字样
- 这类写库脚本默认以 `--dry-run` 预览和日志核对作为主要验证方式，不额外维护脚本测试文件

#### check_recommendation_blacklist_filter.py

直接使用推荐 seed 黑名单召回 Jable 资源，并复用推荐过滤逻辑检测黑名单是否生效

```bash
# 检测前 20 个黑名单条目
uv run python scripts/check_recommendation_blacklist_filter.py

# 强制刷新 Jable 缓存，并输出详细日志
uv run python scripts/check_recommendation_blacklist_filter.py --force-refresh --verbose

# 多翻页并保存完整检测结果
uv run python scripts/check_recommendation_blacklist_filter.py --max-pages 2 --json-output /tmp/blacklist-check.json
```

**功能说明**:

- 读取 `RecommendationSeedProfile(is_blocked=true)` 中的 actor / genre 黑名单
- 对 Jable source slug 直接请求 model / tag / category 页面；genre slug 会同时尝试 `/tags/` 和 `/categories/`，用于验证两类标签差异
- 对只有名称、没有 source slug 的黑名单，回退到 Jable 搜索
- 对候选补充 Jable 详情页元数据后，复用推荐过滤逻辑检查是否被过滤
- 发现漏过滤候选时会输出 `LEAK` 日志，并以退出码 `1` 结束；全部过滤成功时退出码为 `0`

#### fix_actor_avatars.py

检查并修复演员头像文件

```bash
# 只检查不修复（默认模式，安全）
uv run python scripts/fix_actor_avatars.py

# 或明确指定 dry-run
uv run python scripts/fix_actor_avatars.py --dry-run

# 实际执行修复和下载
uv run python scripts/fix_actor_avatars.py --fix

# 限制处理数量（测试用）
uv run python scripts/fix_actor_avatars.py --fix --limit 10

# 强制重新下载所有头像（即使文件已存在）
uv run python scripts/fix_actor_avatars.py --fix --force

# 组合使用：强制重新下载前 5 个演员的头像
uv run python scripts/fix_actor_avatars.py --fix --force --limit 5
```

**参数说明**:

- `--fix`: 实际执行修复操作（默认只检查不修复）
- `--dry-run`: 只检查不修复（默认模式，可省略）
- `--limit N`: 限制处理的演员数量，用于测试
- `--force`: 强制重新下载所有头像，即使文件已存在

**功能说明**:

- 检查所有演员的 `avatar_filename` 字段是否为空
- 如果为空但有 `avatar_url`，尝试下载头像
- 验证 `avatar_filename` 对应的文件是否实际存在
- 如果文件不存在，使用 `avatar_url` 重新下载
- 自动过滤占位符URL（nowprinting.gif）
- 使用配置的代理设置（如果启用）
- 提供详细的统计报告

**注意事项**:

- 默认 DRY-RUN 模式不会实际下载，只显示需要处理的项
- `--force` 参数会重新下载所有头像，请谨慎使用

### 🎨 资源处理脚本

#### generate_thumbnails.py

生成封面缩略图

```bash
# 生成所有尺寸的缩略图
uv run python scripts/generate_thumbnails.py

# 强制重新生成
uv run python scripts/generate_thumbnails.py --force

# 只生成特定尺寸
uv run python scripts/generate_thumbnails.py --sizes small,medium
```

**依赖**: `uv add pillow`

### 📚 文档生成脚本

#### generate_openapi.py

生成 OpenAPI 文档

```bash
# 生成 OpenAPI 文档
uv run python scripts/generate_openapi.py
```

输出文件: `doc/openapi.yaml`

## 🔍 使用注意事项

### 通用建议

1. **预览先行**: 大多数脚本支持 `--dry-run` 或预览模式，建议先预览
2. **备份数据**: 执行修改操作前建议备份数据库
3. **检查日志**: 注意查看脚本输出的日志信息
4. **限制数量**: 首次使用时可用 `--limit` 限制处理数量

### 环境要求

- Python 3.11+
- uv 包管理器
- Django 环境已配置
- Redis 服务运行中（Celery 任务需要）

### 依赖检查

```bash
# 检查必需的系统工具
ffprobe --version  # 用于 fix_durations.py
jq --version       # 用于测试脚本

# 安装 Python 依赖
uv sync
```

## 📝 编写新脚本的建议

1. **添加 shebang**: `#!/usr/bin/env python`
2. **详细的文档字符串**: 包括功能、用法、选项说明
3. **支持参数**: 使用 argparse 提供命令行选项
4. **预览模式**: 提供 `--dry-run` 选项
5. **进度提示**: 处理大量数据时显示进度
6. **错误处理**: 捕获并记录错误，不要让脚本崩溃
7. **日志输出**: 使用 logger 记录关键操作

## 🔗 相关文档

- [数据库架构](../doc/database.md)
- [API 接口文档](../doc/interface.md)
- [调试指南](../doc/debug.md)

## MissAV 下载链路检查

`uv run python scripts/check_missav_download.py --avid FC2-PPV-4992580 --segments 2`
只把 1–8 个分段下载到自动清理的临时目录，复用正式 HLS 适配器与 FFmpeg 产生 MP4，
再由 ffprobe 验证容器。不会覆盖影片库或改变资源记录。
使用目标部署的数据库与资源目录配置；`--refresh` 重新解析当前页面地址（不写资源数据库），
`--ca-file PATH` 为开发环境提供有效 CA 文件。ffmpeg／ffprobe 必须在 PATH。

## 本機字幕引擎安裝

新翻譯模型：先啟動 Ollama，再執行 `./scripts/setup-hymt3.ps1`（無參數），
下載官方 Hy-MT3-1.8B Q4 並建立修正聊天模板的獨立別名。完成後字幕面板可選
「直譯 · Hy-MT3 1.8B Q4」。模型授權為 Apache-2.0，沿用 Ollama 的雜湊驗證。

Windows 執行 `./scripts/setup-subtitles.ps1 [-EnvironmentPath ABSOLUTE_DIRECTORY]`，
建立獨立 `.subtitle-venv`、安裝固定上游版本並測試載入。
輸出 NASSAV_SUBTITLE_PYTHON 路徑；詳見 [字幕設計](../doc/subtitles.md)。

## 字幕比較工具

Phase 1/2 唯讀診斷另使用獨立字幕 Python 執行：

```powershell
.\.subtitle-venv\Scripts\python.exe scripts/diagnose_subtitle_phases.py --video ABS_VIDEO --models ABS_ENGINE_DATA --output ABS_REPORT_DIR --database ABS_SQLITE
.\.subtitle-venv\Scripts\python.exe scripts/diagnose_subtitle_phases.py --summarize ABS_REPORT_DIR
.\.subtitle-venv\Scripts\python.exe scripts/diagnose_subtitle_phases.py --translation-startup --output ABS_REPORT_DIR
.\.subtitle-venv\Scripts\python.exe scripts/diagnose_subtitle_phases.py --extract-only --video ABS_VIDEO --output ABS_REPORT_DIR
```

預設固定擷取從第 60 秒起的 60、300、1800 秒音訊，每種長度首次／接續各一次；
extreme、Hy-MT3 7B、繁中、上下文、完整校正及異常片段重辨識保持開啟。
`--lengths` 可縮小測量範圍；正式報告須標明實際完成的長度，不能把短測當長測。
執行前等待所指定正式 SQLite 的字幕工作結束，不重啟服務。僅在同磁碟測試目錄
建立已安裝模型／執行資產的 hardlink，各次的側車字幕與可寫快取獨立。
報告含系統級 CPU／GPU／RAM／VRAM 取樣、函式含巢狀耗時、Ollama token／載入回條。
程序級記憶體、WDDM 共用 GPU 記憶體及精確卸載層數無法從此探針取得，不以推估補齊。
冷／熱名稱僅代表執行次序，會保留實際模型駐留狀態；不強制卸載或修改 keep_alive。
固定樣本、原始輸出與日誌留在報告目錄，包含對白，非正式字幕目錄。
預設使用 CPU；`--asr-backend cuda --cuda-runtime ABS_VERIFIED_RUNTIME` 可測試已驗證的
CUDA 包。各輪 manifest 記錄所選 backend，仍不修改正式設定或模型。
請使用全新報告目錄，避免舊快取污染量測。`--translation-startup` 等待模型自然卸載後，
以同一字幕與上下文直接推論兩次，繞過 SQLite，測量真正的冷／熱差異；不強制卸載。
`--extract-only` 在推論結束後獨立測量原片擷取，並檢查音訊長度與 SHA-256 相同。
修復前基準與失敗條件見 [Phase 1/2 報告](../doc/subtitle-phase12-report.md)；
後續長片修復與完整 CUDA 對照見 [Phase 2.5／3 驗收](../doc/subtitle-cuda-report.md)。

### 官方 Whisper CUDA 驗證與安裝

從 [官方 v1.9.1 Release](https://github.com/ggml-org/whisper.cpp/releases/tag/v1.9.1)
取得 `whisper-cublas-12.4.0-bin-x64.zip`。安裝器固定校驗 archive SHA-256
`106a2030eff8998e4ef320fe72e263a78449e9040386ee27c41ea80b001b601b`，
只接受原有 large-v3 Q5_0 權重，不下載或替換模型。

```powershell
.\.subtitle-venv\Scripts\python.exe scripts/setup_whisper_cuda.py --archive ABS_ZIP --data ABS_ENGINE_DATA --sample ABS_PCM_WAV --output ABS_NEW_DIAGNOSTIC_DIR
```

sample 為 1–300 秒已知含語音的 PCM16 mono 16kHz WAV。先在全新 output 目錄解壓，
使用既有 beam/best-of 設定推論並經原解析器檢查時間戳，要求日誌證實 CUDA0；
成功才建立含逐檔及模型雜湊的 `Release/nassav-cuda.json`。output 保留原始 JSON 與日誌。
不以 CUDA DLL 存在或 nvidia-smi 的版本文字當作相容性成功。

加 `--install` 才將驗證包複製到 DataDir 的獨立 `subtitle_tools/whisper-cuda/v1.9.1/Release`，
既有目的地會拒絕覆蓋。CPU 目錄、模型與使用者字幕不變；部署的 ASRBackend=auto 才會選用。
驗證與安裝也使用共用 GPU 鎖並等待現有模型自然釋放，從不強制卸載 Ollama 模型。
完整 60／300／1800 秒 A/B 仍需另用上述效能探針執行，短煙測不代替品質驗收。

`uv run python scripts/benchmark_subtitles.py --audio AUDIO --output REPORT.json`
以相同短片比較字幕引擎。可指定 --runtime、--data、--start、--seconds（最多 300）、
--qualities auto quality extreme、--translations local hy-mt3 hy-mt3-7b、--refine。
--reference 指向人工日文文字時才計算 CER。報告含耗時、時間軸、runner 記憶體
與 Ollama 配置；runner 記憶體不包含原生辨識子程序。字幕文字會寫入報告。

### Phase 4A 模型生命週期對照

以字幕 Python 執行 `scripts/benchmark_subtitle_lifecycle.py --samples ABS_PHASE12_REPORT --models ABS_ENGINE_DATA --output ABS_NEW_REPORT`。
樣本目錄需要既有 `60-cold/sample.wav`、`300-cold/sample.wav`、`1800-cold/sample.wav`。
比較共享原行為、整軌釋放及跨語言保留；`--quick` 僅測 60 秒，不能取代完整驗收。
固定極致品質、7B Q4、上下文與二次校正，保留原始日誌、配置、音訊與程式雜湊。
必須使用全新輸出目錄；既有權重只 hardlink，所有字幕與可寫快取隔離。
只等待共享模型自然到期，不強制卸載共享模型。實測見 [Phase 4A 驗收](../doc/subtitle-phase4a-report.md)。

### Phase 4B／4C 證據與中斷恢復

`uv run python scripts/audit_subtitle_timing.py --cache ABS_TIMING_JSON --audio ABS_PCM --output ABS_NEW_DIRECTORY`
離線驗證來源映射、對白完整性及重新斷句，保留精度分類與最多六段音訊抽查 WAV。
優先抽出文字改寫／來源不明的降級段，其次邊界修正與句段時間；人工抽查狀態預設 pending。
只讀原快取及 PCM，不改正式字幕或快取。

以字幕 Python 執行 `scripts/benchmark_subtitle_checkpoints.py --samples ABS_PHASE12 --models ABS_ENGINE_DATA --output ABS_NEW_REPORT`。
使用既有 60／300／1800 秒固定 PCM；`--quick` 只測 60 秒，不能代替完整驗收。
分別測空快取、命中、原部署版本中途取消、增量取消恢復、父程序異常退出恢復，
以及 180／8／1 視窗批次。所有字幕、快取與資料隔離，既有模型只 hardlink。
部署新版本後重跑時，以 `--legacy-recovery ABS_OLD_RECOVERY_PY` 指定保留的舊版取消對照；
首次部署前可省略，使用當時已安裝版本。不能把新版當成舊版對照。
保留程式／音訊雜湊、遙測、原生 PID 釋放檢查、完整日誌及輸出字幕。
內部 `--scenario`、`--batch-size`、`--child` 供子程序量測，不是正式品質設定。
結果及限制見 [Phase 4B／4C 驗收](../doc/subtitle-phase4bc-report.md)。

### Phase 5 翻譯專用與整合驗證

以下使用字幕 Python，不需重新執行 ASR，各 output 均須為全新目錄：

- `scripts/benchmark_subtitle_translation.py --sources ABS_PHASE4_MATRIX --output ABS_NEW_REPORT`
  凍結已保存日文、模型 digest、Prompt 與參數，比較模型未載入／已駐留，略過 SQLite。
  `--lengths 60 300 1800`、`--parallel 1 2 4` 可限縮矩陣，P2 未完全 GPU 駐留時跳過 P4。
  `--provider ABS_PROVIDER_PY` 重播保留的基準，`--context-tokens 2048|4096`、`--flash-attention`
  只在私有服務實驗，不改正式或共享設定。2048 要逐請求通過保守容量上界，不能截斷輸入。
- `scripts/experiment_subtitle_translation.py --source ABS_JA_SRT --provider ABS_FROZEN_PROVIDER_PY --output ABS_NEW_REPORT`
  測相同 Prompt 的 KV 回條、1／2／4／8 段 JSON 批次與 ID／語言篩檢；失敗降為較小批次或逐段，
  仍完整校正。啟發式異常旗標僅供人工檢查，不能當成語意品質或選擇性校正的等效證據。
- `scripts/verify_subtitle_translation_recovery.py --source ABS_JA_SRT --output ABS_NEW_REPORT`
  測初稿／校正取消、提交後父程序異常退出、只補缺失階段與完整命中；使用前三段凍結來源。
  內部 --child／--data 供獨立子程序，不發布正式 SRT。
- `scripts/benchmark_subtitle_translation_pipeline.py --sources ABS_PHASE4_MATRIX --models ABS_ENGINE_DATA --legacy-provider ABS_PHASE4_PROVIDER_PY --output ABS_NEW_REPORT`
  舊／新翻譯的 60／300／1800 秒冷快取、完整命中、部分階段及多語整合；複製既有來源與證據，
  禁止 ASR 呼叫。內部 --child／--variant 選擇量測 adapter。只動隔離字幕與可寫快取。
  `--variants legacy|new`、`--lengths 60 300 1800`、`--cold-only` 可只重跑受後續修改影響的比較。

保留原始事件、輸出、配置、模型配置與遙測；load_duration 不等於重新載入次數，
伺服器排隊時間無法獨立量測時留空，不以階段 inclusive 時間相加當作總時間。
實測、人工品質狀態與回退見 [Phase 5 驗收](../doc/subtitle-phase5-report.md)。

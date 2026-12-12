# 测试套件总览

`uv run pytest tests/test_video_insights.py -v` 驗證觀看洞察、有效時間、區間聯集、
資料清除、回顧快照與 X 片段收藏，不需要外部服務。
Windows 完整測試建議先設定 `$env:PYTHONUTF8 = '1'`，避免既有測試以 cp950 讀取 UTF-8。

`uv run --extra mcp pytest tests/test_mcp_library.py -v` 驗證可選 MCP 的
認證、協議、六個唯讀工具、資料投影、分頁與輸入限制。
官方 Client 的 auto／legacy 模式經 ASGI HTTP transport 驗證；
不使用正式資料、不存取外部 AI。驗收完整後端時使用 `uv run --extra mcp pytest tests/ -v`。
詳見 [MCP 串接](../doc/mcp-connector.md)。

测试默认使用独立进程内缓存；`cache.clear()` 不再连接桌面使用的 Redis DB。
Windows 串流测试需要允许本机 socket：asyncio 事件循环初始化依赖 socketpair。
受限环境曾停在 accept；需在允许本机连线的环境运行，不能据此判断影片读取有误。
完整验证须包含 `test_video_lookahead.py` 和 `test_xvideo_library.py`，不再排除串流测试。

开发环境使用 `uv sync --extra mcp --group dev` 安装可選 MCP SDK 與 Django 类型描述后运行 Pyright。
模型动态 ID 和反向关联只在 TYPE_CHECKING 中声明，不改变数据库结构。
`test_source_failure_contract.py` 覆盖属性顺序、番号边界及 CDN UserDisable 错误传播。
Cookie TTL／版本刷新测试使用模块级可控单调时钟，避免 Windows 时钟粒度造成
10ms sleep 后到期时间仍相同的偶发失败；不改变生产缓存到期规则。

`uv run pytest tests/test_maintenance_contract.py tests/test_playback_progress.py
tests/test_playback_progress_sync.py tests/test_actor_profile.py tests/test_actor_avatar_upload.py
tests/test_actor_filters.py tests/test_resource_collections.py -v` 检查桌面维护接口、
断点进度、旧设备样本、清单、未评分筛选与元数据缓存标识。

`uv run pytest tests/test_genre_identity.py -v` 验证繁简分类复用、旧分类 ID 保留、
只读预览、修复幂等、日文保留及分类跳转后包含原作品。

`uv run pytest tests/test_identity_links.py -v` 覆盖括号别名复用演员、歧义姓名、
指定作品关联修复及厂商跳转后包含原作品的完整 API 链路。

`uv run python -X utf8 -m pytest tests/test_desktop_contract.py tests/test_resource_rating_note.py
tests/test_resource_production.py tests/test_publishers.py tests/test_series_groups.py -v`
覆盖桌面编辑接口、厂商／系列跳转、地区选项、下载器选择与非 UTF-8 工具输出。

本文档提供 NASSAV 后端测试套件的完整概览和使用指南。

## Byparr 页面抓取测试

`uv run pytest tests/test_missav_metadata.py -v` 验证 MissAV 详情元数据备援、
类别与厂商链接区分、外部刮削优先级、部分数据刷新保留及离线补齐命令的幂等性。

`test_page_fetching.py` 也覆盖正常详情页附带 Cloudflare JavaScript Detections
背景脚本时不被误判为挑战页，同时确认真正的挑战页、跨域跳转及不符合来源结构的页面仍被拒绝。
`test_source_page_fetching.py` 也覆盖 MissAV 播放器 CDN 子网域、packer 空字典项、
播放清单的 Origin/Referer 与代理，以及保留完整播放器地址中的查询参数。

旧的 `test_resource_samples.py`、`test_real_resource_kir062.py` 和 `test_debug_requests.py` 会访问真实目标站，默认跳过；仅设置 `NASSAV_EXTERNAL_TESTS=1` 才运行，其中资源测试可能写入测试数据库和资源文件。

`test_browser_page_client.py`、`test_page_fetching.py`、`test_browser_fetch_config.py` 与 `test_source_page_fetching.py` 均为离线测试。`test_browser_fetch_integration.py` 使用 `external` 标记，默认在发起网络请求前跳过；显式启用后服务不可用会失败。运行时使用当前确认存在的详情页，避免旧固定编号已失效。

```bash
uv run pytest tests/test_browser_page_client.py tests/test_page_fetching.py tests/test_browser_fetch_config.py tests/test_source_page_fetching.py -v
BROWSER_FETCH_EXTERNAL=1 \
BROWSER_FETCH_URL=http://127.0.0.1:8192 \
BROWSER_FETCH_MISSAV_URL=https://missav.ai/cn/ipzz-912 \
BROWSER_FETCH_MISSAV_AVID=IPZZ-912 \
BROWSER_FETCH_JABLE_URL=https://jable.tv/videos/jur-466/ \
BROWSER_FETCH_JABLE_AVID=JUR-466 \
uv run pytest tests/test_browser_fetch_integration.py -v
```

## 访问与业务隔离回归

[项目质量与运行边界](../../docs/project-quality.md)概述访问和部署要求。本节覆盖 Cookie、设置、资源删除、推荐重置、资源添加/刷新、下载进度、WebSocket 重连和数据库备份的隔离样本。以下命令在 `django_backend/` 下运行；使用无凭证模板与 SQLite 测试库，不连接开发 PostgreSQL。删除及备份样本另用 pytest 临时目录。

```bash
DB_ENGINE=sqlite DATABASE_PATH=/tmp/nassav-p0-pytest.sqlite3 \
NASSAV_CONFIG_PATH=config/template-config.yaml \
uv run pytest tests/test_source_cookie_api.py tests/test_user_settings.py \
  tests/test_recommendations_demo.py::test_recommendation_reset_endpoint_clears_history_but_preserves_blocklist \
  tests/test_scrape_jobs.py::test_single_api_returns_202_with_status_capability \
  tests/test_scrape_jobs.py::test_status_endpoint_returns_snapshot \
  tests/test_metadata_format.py::test_refresh_resource_preserves_existing_actor_relations_when_scrape_fails \
  tests/test_p0_regression.py -q
```

前端任务快照恢复样本：`cd ../vue_frontend && node --test tests/scrapeJobs.test.js`。外站、真实 Worker 与 PostgreSQL 恢复不由上述离线测试覆盖。

## 数据库模式回归

`test_database_configuration.py` 使用隔离子进程验证 Compose 引擎冲突会在连接前失败，以及 PostgreSQL 连接失败不会创建 SQLite 文件。Compose 的两种模式与三个队列的现行配置见[部署说明](../doc/compose-deployment.md)。

```bash
DB_ENGINE=sqlite DATABASE_PATH=/tmp/nassav-p2-pytest.sqlite3 \
NASSAV_CONFIG_PATH=config/template-config.yaml \
uv run pytest tests/test_database_configuration.py -q
```

## 测试架构说明

本项目测试已迁移至 **pytest** 框架，使用 fixtures 进行测试数据管理。所有新测试和重构的测试都应遵循 pytest 规范。

### 通用 Fixtures（conftest.py）

项目提供以下可复用的 fixtures：

- `actor_factory`: 创建演员对象的工厂函数
- `resource_factory`: 创建资源对象的工厂函数
- `genre_factory`: 创建类别对象的工厂函数
- `api_client`: DRF APIClient 实例
- `client`: Django test client 实例
- `assert_api_response`: API 响应验证辅助函数
- `resource_with_actors`: 创建带演员的资源
- `resource_with_genres`: 创建带类别的资源
- `bulk_resources`: 批量创建资源

## 测试文件分类

### ✅ 已重构为 pytest 的测试

#### 1. test_actors_api.py

- **功能**: 测试演员相关 API
- **端点**: `/api/resources/?actor=...`, `/api/actors/`
- **运行**: `uv run pytest tests/test_actors_api.py -v`
- **fixtures**: `setup_actors_with_resources`, `api_client`

#### 2. test_genres_api.py

- **功能**: 测试类别/标签相关 API
- **端点**: `/api/resources/?genre=...`, `/api/genres/`
- **运行**: `uv run pytest tests/test_genres_api.py -v`
- **fixtures**: `setup_genres_with_resources`, `api_client`

#### 3. test_resources_list.py

- **功能**: 测试资源列表、过滤，以及按发行时间排序（缺失日期视为最早）
- **端点**: `/api/resources/`
- **运行**: `uv run pytest tests/test_resources_list.py -v`
- **fixtures**: `setup_resources`, `api_client`

#### 4. test_views_resource.py

- **功能**: 测试资源相关视图和文件操作
- **端点**: `/api/resource/metadata`, `/api/downloads/abspath`
- **运行**: `uv run pytest tests/test_views_resource.py -v`
- **fixtures**: `api_client`, `resource_factory`, `tmp_path`, `settings`

#### 4.1 test_video_lookahead.py

- **功能**: 直向劇院串流只放行播放位置之後約 20 秒
- **端點**: `/api/downloads/{avid}/stream?lookahead=20`, `/api/downloads/{avid}/lookahead`
- **运行**: `uv run pytest tests/test_video_lookahead.py -v`
- **fixtures**: `api_client`, `resource_factory`, `tmp_path`, `settings`

#### 5. test_serializers.py

- **功能**: 测试序列化器的数据转换和验证
- **覆盖**: ResourceSummarySerializer
- **运行**: `uv run pytest tests/test_serializers.py -v`
- **fixtures**: `resource_with_relations`

#### 6. test_actor_avatar_api.py

- **功能**: 测试演员头像功能完整流程
- **运行**: `uv run pytest tests/test_actor_avatar_api.py -v`
- **fixtures**: `actor_factory`, `resource_factory`, `api_client`

#### 6.1 test_actor_profile.py

- **功能**: 测试演员个人资料的写入、清除、校验，以及列表回传
- **运行**: `uv run pytest tests/test_actor_profile.py -v`
- **fixtures**: `actor_factory`, `api_client`

#### 7. test_actors_list_filter.py

- **功能**: 测试演员列表 API 过滤功能
- **覆盖**: 验证演员列表只返回有作品的演员
- **运行**: `uv run pytest tests/test_actors_list_filter.py -v`
- **fixtures**: `setup_actors`, `client`

### 其他测试文件

#### 8. test_video_time_sort_filter.py

- **功能**: 测试视频时间排序时的过滤逻辑
- **覆盖**: 按 video_create_time 排序时只返回已下载资源
- **运行**: `uv run pytest tests/test_video_time_sort_filter.py -v`
- **fixtures**: `setup_video_resources`, `resource_factory`

#### 9. test_javbus_actor_parsing.py

- **功能**: 测试 Javbus 女优名解析（防止括号内容被截断）
- **覆盖**: 从 img title 属性提取完整女优名
- **运行**: `uv run pytest tests/test_javbus_actor_parsing.py -v`
- **fixtures**: `javbus_html_content`, `javbus_scraper`

#### 10. test_fix_actor_names.py

- **功能**: 测试演员名称正常性判断逻辑
- **覆盖**: 判断演员名是否被截断（括号匹配检测）
- **运行**: `uv run pytest tests/test_fix_actor_names.py -v`

#### 11. test_actor_avatar_extraction.py

- **功能**: 测试演员头像 URL 提取
- **类型**: 纯单元测试，不依赖数据库
- **运行**: `uv run pytest tests/test_actor_avatar_extraction.py -v`

#### 12. test_user_settings.py

- **功能**: 测试用户设置 API
- **端点**: `/api/setting`
- **运行**: `uv run pytest tests/test_user_settings.py -v`

#### 13. test_resource_samples.py

- **功能**: 测试资源样例的完整流程和数据有效性
- **覆盖**:
  - 不存在的资源（TEST-001, TEST-002, TEST-003）- 预期失败
  - 真实存在的资源（MIMK-054, VEMA-208, OVG-206）- 预期成功
  - 主要使用 Jable 作为 Source
  - 验证数据库数据的有效性和一致性
- **运行**:
  - 全部测试: `uv run pytest tests/test_resource_samples.py -v`
  - 不存在资源: `uv run pytest tests/test_resource_samples.py::test_nonexistent_resources -v`
  - 真实资源: `uv run pytest tests/test_resource_samples.py::test_real_resources -v`

### 集成测试（Integration Tests）

#### 14. test_ws.py

- **功能**: 测试 WebSocket 实时通信
- **端点**: `/ws/tasks/`
- **运行**: `uv run pytest tests/test_ws.py -v`
- **依赖**: Redis 服务

#### 15. test_translator.py

- **功能**: 测试 Ollama 翻译器功能
- **运行**: `uv run python tests/test_translator.py --batch --count 10`
- **依赖**: Ollama 服务

#### 16. test_translator_manager.py

- **功能**: 测试翻译管理器和重试机制
- **运行**: `uv run python tests/test_translator_manager.py`
- **依赖**: Ollama 服务

#### 17. test_translation_cleaning.py

- **功能**: 测试翻译结果后处理清理功能
- **运行**: `uv run python tests/test_translation_cleaning.py`
- **说明**: 验证翻译结果中多余说明文字的清理效果

### Shell 脚本测试（Shell Script Tests）

#### 18. test_api.sh

- **功能**: 综合 API 测试脚本
- **运行**: `./tests/test_api.sh --verbose`
- **依赖**: curl, jq (可选)

#### 19. test_mock_download.sh

- **功能**: 模拟下载任务批处理测试
- **运行**: `./tests/test_mock_download.sh --duration 30`
- **依赖**: curl, jq (可选)

#### 20. test_websocket.sh

- **功能**: WebSocket 实时监听测试
- **运行**: `./tests/test_websocket.sh`
- **依赖**: wscat 或 websocket-client (Python)

---

## 快速开始

### 运行所有 pytest 测试

```bash
cd django_backend
uv run pytest tests/ -v
```

### 运行已重构的核心 API 测试

```bash
cd django_backend
uv run pytest tests/test_actors_api.py tests/test_genres_api.py tests/test_resources_list.py tests/test_views_resource.py tests/test_serializers.py -v
```

### 运行特定测试

```bash
# 单个测试文件
uv run pytest tests/test_actors_api.py -v

# 单个测试函数
uv run pytest tests/test_actors_api.py::test_actor_filter_by_name -v

# 带标记的测试
uv run pytest tests/ -v -m django_db
```

### 运行 Shell 脚本测试

```bash
cd django_backend/tests

# 赋予执行权限
chmod +x *.sh

# 综合 API 测试
./test_api.sh --verbose

# 模拟下载测试
./test_mock_download.sh

# WebSocket 测试
./test_websocket.sh
```

---

## 测试环境设置

### 必需服务

1. **Redis** (用于 Celery 和 Channels)

   ```bash
   redis-server
   ```

2. **Django 服务器** (用于 Shell 脚本测试)

   ```bash
   uv run python manage.py runserver
   ```

3. **Celery Worker** (用于任务队列测试)

   ```bash
   uv run celery -A django_project worker -l info
   ```

4. **Ollama 服务** (用于翻译测试，可选)

   ```bash
   ollama serve
   ```

### 环境变量

创建 `.env` 文件用于测试：

```bash
# 测试环境配置
DEBUG=True
SECRET_KEY=test-secret-key
ALLOWED_HOSTS=localhost,127.0.0.1
```

---

## 测试覆盖率

### 生成覆盖率报告

```bash
# 安装 coverage
pip install coverage

# 运行测试并收集覆盖率
coverage run --source='.' manage.py test tests/

# 生成报告
coverage report

# 生成 HTML 报告
coverage html
# 在浏览器中打开 htmlcov/index.html
```

---

## 持续集成 (CI/CD)

### GitHub Actions 示例

```yaml
name: Tests

on: [push, pull_request]

jobs:
  test:
    runs-on: ubuntu-latest

    services:
      redis:
        image: redis:latest
        ports:
          - 6379:6379

    steps:
      - uses: actions/checkout@v2

      - name: Set up Python
        uses: actions/setup-python@v2
        with:
          python-version: '3.12'

      - name: Install dependencies
        run: |
          cd django_backend
          pip install uv
          uv sync

      - name: Run migrations
        run: |
          cd django_backend
          uv run python manage.py migrate

      - name: Run unit tests
        run: |
          cd django_backend
          uv run python manage.py test tests/

      - name: Run shell script tests
        run: |
          cd django_backend/tests
          chmod +x test_api.sh
          ./test_api.sh
```

---

## 常见问题

### Q: 测试时出现数据库错误

**A:** Django 测试使用独立的测试数据库，每次测试后自动清理。如果遇到问题，手动删除测试数据库：

```bash
rm db.sqlite3
python manage.py migrate
```

### Q: WebSocket 测试失败

**A:** 确保：

1. Redis 服务正在运行
2. 已安装 channels 和 channels-redis
3. settings.py 中正确配置了 CHANNEL_LAYERS

### Q: 翻译测试失败

**A:** 确保：

1. Ollama 服务正在运行（`ollama serve`）
2. 已下载所需模型（`ollama pull qwen2.5:7b`）
3. config.yaml 中正确配置了翻译器

### Q: Shell 脚本测试返回 403

**A:** 在 `.env` 中设置 `DEBUG=True` 以启用调试接口

---

## 测试编写指南

### 编写新的 pytest 测试（推荐）

```python
#!/usr/bin/env python
"""
新测试文件说明

功能：
1. 描述测试功能点1
2. 描述测试功能点2

运行方式：
    uv run pytest tests/test_new_feature.py -v
"""

import pytest


@pytest.fixture
def setup_test_data(resource_factory, actor_factory):
    """创建测试数据的 fixture"""
    resource = resource_factory(avid="TEST-001", original_title="测试")
    actor = actor_factory(name="测试演员")
    resource.actors.add(actor)
    return {"resource": resource, "actor": actor}


@pytest.mark.django_db
def test_feature(api_client, setup_test_data):
    """测试功能描述"""
    response = api_client.get("/nassav/api/endpoint/")
    assert response.status_code == 200

    data = response.json()
    assert data["code"] == 200
```

### 使用通用 Fixtures

项目提供的通用 fixtures 可以直接使用：

```python
@pytest.mark.django_db
def test_with_factories(actor_factory, resource_factory, genre_factory):
    """使用工厂 fixtures 创建测试数据"""
    actor = actor_factory(name="演员A")
    resource = resource_factory(avid="TEST-001")
    genre = genre_factory(name="类别A")

    resource.actors.add(actor)
    resource.genres.add(genre)

    assert resource.actors.count() == 1


@pytest.mark.django_db
def test_with_api_client(api_client):
    """使用 API client 测试端点"""
    response = api_client.get("/nassav/api/resources/")
    assert response.status_code == 200
```

### 编写新的 Shell 测试

```bash
#!/bin/bash
# 新测试脚本说明
# 功能：描述脚本功能
# 用法：./test_new_feature.sh [选项]

# 实现测试逻辑
```

---

## 测试最佳实践

1. **使用 pytest + fixtures**: 所有新测试应使用 pytest 框架和 fixtures
2. **独立性**: 每个测试应独立运行，不依赖其他测试的执行顺序
3. **可重复性**: 测试结果应该可重复，避免随机性
4. **清晰性**: 测试名称应清楚描述测试内容（使用 `test_` 前缀）
5. **完整性**: 测试应覆盖正常流程和异常情况
6. **速度**: 保持测试运行速度，避免长时间等待
7. **使用工厂 fixtures**: 优先使用 conftest.py 中定义的工厂函数创建测试数据
8. **标记数据库测试**: 使用 `@pytest.mark.django_db` 标记需要数据库的测试

## 重构说明

本项目测试代码已进行系统性重构（2026-01-03），主要改进：

### Phase 1: 基础设施

- ✅ 增强 conftest.py 提供通用 fixtures
- ✅ 添加 assert_api_response, resource_with_actors 等辅助函数

### Phase 2: 核心 API 测试重构（5个文件）

- ✅ test_actors_api.py - 演员 API
- ✅ test_genres_api.py - 类别 API
- ✅ test_resources_list.py - 资源列表
- ✅ test_views_resource.py - 资源视图
- ✅ test_serializers.py - 序列化器

### Phase 3: 业务逻辑测试重构（3个文件）

- ✅ test_video_time_sort_filter.py - 视频时间排序过滤
- ✅ test_javbus_actor_parsing.py - Javbus 演员解析
- ✅ test_fix_actor_names.py - 演员名称修复判断

### 清理工作

- 🗑️ 删除 demo_javbus_fix.py（演示脚本，已被测试覆盖）
- 🗑️ 删除 test_genres_filtering.py（功能重复，已被 test_genres_api.py 覆盖）

### 重构收益

- 📉 减少代码重复约 40-50%
- 🎯 统一测试风格（全部使用 pytest）
- 🔧 提高可维护性（集中管理测试数据）
- ⚡ 提升测试速度
- 📖 提升代码可读性

---

**最后更新**: 2026-09-28

## 异步资源任务测试

`test_scrape_jobs.py` 使用内存任务存储和 mock 的业务执行，验证去重、入队失败清理、阶段与终态、批量部分失败及状态查询令牌，不访问外部站点：

```bash
uv run pytest tests/test_scrape_jobs.py -v
```

## 进度通道测试

`test_ws.py` 覆盖并发 WebSocket 握手不受慢速 Celery 队列检查阻塞，以及下载进度事件与刮削阶段事件保持独立。运行：

```bash
uv run pytest tests/test_ws.py -v
```

### Compose Ollama 模型就绪检查

`uv run pytest tests/test_ensure_ollama_model.py -q` 验证可选 Ollama profile 在翻译 worker 启动前拉取并确认当前配置的模型，以及 `OLLAMA_URL` 容器地址覆盖。

## X 影片庫

`uv run pytest tests/test_xvideo_library.py -q` 驗證擴充功能 HTML 與縮圖入庫、舊第一幀封面改成同名縮圖、手動欄位在重掃後保留、缺檔紀錄、Range 串流與播放進度。

## 下载代理隔离测试

`uv run pytest tests/test_download_proxy_isolation.py -q` 验证 `Proxy.download_url` 的默认值、可选环境覆盖，以及下载器子进程不继承 worker 的系统代理变量。

## 数据库配置和备份

`test_database_configuration.py` 覆盖 SQLite 默认配置、PostgreSQL 缺失密码时的快速失败，以及 PostgreSQL 模式清理时保留 SQLite 回滚快照。

```bash
uv run pytest tests/test_database_configuration.py -v
```

## 照片庫測試

`uv run pytest tests/test_photo_library.py -q`：獨立照片 API、圖片驗證與去重、縮圖、
分類、最近瀏覽、增量掃描及來源保護。全程使用測試資料庫與暫存圖片目錄。

## 字幕測試

`test_subtitle_translation.py` 驗證獨立 Provider、上下文快取隔離、模型版本與語言
分離、取消與逐句輸出數量，無需 GPU。

`uv run pytest tests/test_subtitles.py -q`：時間軸、SRT／VTT、安全匯入與路徑限制、
登入、重複任務、取消與過期復原。使用替代引擎，不下載模型。

## 儲存位置測試

uv run pytest tests/test_storage_paths.py tests/test_storage_stats.py tests/test_photo_library.py tests/test_subtitles.py -q：目錄設定、容量、照片與字幕相容性；使用隔離資料。

## 進階字幕測試

人物詞庫：`uv run pytest tests/test_subtitle_entities.py tests/test_subtitles.py -q`。
不下載模型；自動測試不代表已驗證真實影片的人名辨識正確率。

`test_subtitle_timing_evidence.py` 與分段整合測試涵蓋局部文字改寫後逐段保留可靠 token，
拒絕跨時間借用／裁切 token，保留原始證據，並區分文字變動與原生時間證據不足。

`test_subtitle_asr_backend.py` 驗證 CUDA 逐檔／模型校驗、Auto／CUDA／CPU 選擇、
顯存不足、初始化失敗、未實際使用 GPU 的偵測、取消、逾時、GPU 互斥及錯誤路徑保護。
`test_subtitle_recovery.py` 另驗證 CPU 與 CUDA 快取隔離與實際來源回條。

`uv run pytest tests/test_subtitle_presentation.py tests/test_subtitle_segmentation.py tests/test_subtitles.py -q`
覆蓋標點保護、語意換行、無時間快取的文字後製，以及 SRT 時間保持與版本還原。

`test_subtitle_recognition.py` 另涵蓋受限尾界修正與原始證據保留；
`test_subtitle_recovery.py` 驗證重試進度計入已通過的視窗，避免將快取恢復誤顯示為從零辨識。

`uv run pytest tests/test_subtitle_diagnostics.py -q`：獨立效能探針報表計算，驗證
時間戳錯誤回條不會被當成成功、整機 CPU／GPU 指標與 token throughput 單位正確。
不使用 GPU 或正式資料庫。

`test_subtitle_recovery.py`：Whisper 異常視窗單次原模型重試、已驗證快取復用與失效、
壞快取重新驗證及取消；時間戳持續無效時仍拒絕，不能用測試推論真實整片成功。

`test_subtitle_timing_subdivision.py`：整窗重試仍失敗後的有界 PCM 切片辨識，驗證完整音訊覆蓋、
原生 cue／token 平移、原始證據、CUDA／CPU 回條、取消與持續失敗時拒絕發布。

`test_subtitle_assets.py`：完整雜湊共用、同大小／mtime 的檔案替換、讀取中變更、命中時取消。
`test_subtitle_performance.py`：inclusive／exclusive 計時、CUDA0／載入回條、heartbeat 計數及
失敗診斷大小限制。不以單元測試代替原生效能實測。

後製流程位於 `subtitles/postprocess.py`，`test_subtitle_segmentation.py` 覆蓋快取重分段、
版本還原、翻譯映射不足整批拒絕及獨立對齊未支援時不啟動辨識。

`uv run pytest tests/test_subtitle_segmentation.py -q`：驗證音訊時間邊界、停頓、
無 token 時保留原區間、設定、來源完整性、時間軸、原生信心資訊、快取重分段、
重新翻譯保留來源、手動字幕保護及取消。不使用真實影片或下載模型。

`uv run pytest tests/test_subtitle_recognition.py tests/test_subtitles.py -q`
覆蓋 Whisper 零長度片段相容處理、其他無效時間軸拒絕，以及必要 SRT 發布的鎖定重試。

`uv run pytest tests/test_subtitle_advanced.py tests/test_subtitle_translation.py tests/test_subtitles.py -q`
驗證模型白名單、進階選項、手動字幕保護、局部重辨識、二次翻譯快取與取消。

`uv run pytest tests/test_subtitle_model_runtime.py -q` 驗證私有模型目錄、身分拒絕、
共享模型不卸載、活動請求保護、整軌與跨軌釋放、取消及快取略過階段的清理。
單元測試不啟動真實模型；原生取消、父程序崩潰與固定樣本對照另記於
[Phase 4A 驗收](../doc/subtitle-phase4a-report.md)。

`uv run pytest tests/test_subtitle_checkpoints.py tests/test_subtitle_recovery.py tests/test_subtitle_timing_evidence.py -q`
涵蓋完整 JSON 仍被寫入者持有、截斷／非有限數、內容雜湊與身分鍵、批次中途取消、
只恢復待完成視窗、原有 CPU／CUDA 快取相容，以及局部精度分類／來源映射。
完整原生取消與異常退出量測見 [Phase 4B／4C 驗收](../doc/subtitle-phase4bc-report.md)。

`uv run pytest tests/test_subtitle_translation_recovery.py tests/test_subtitle_translation_benchmark.py tests/test_subtitle_translation.py -q`
涵蓋校正取消保留初稿、校正已提交但尚未發布的恢復、舊版完整列、無效快取重驗、
實際初稿與校正身分、有界實驗併發／順序／失敗排空、批次 ID 拒絕及快取命中後的正確階段分類。
私有服務可選 parallel／flash_attention 的限制由 test_subtitle_model_runtime.py 覆蓋。
真實模型／程序退出、GPU 記憶體與翻譯品質差異另記於 [Phase 5 驗收](../doc/subtitle-phase5-report.md)。

## 人物詞庫刪除與排除

`test_subtitle_entities.py` 與 `test_subtitles.py::test_entities_api_saves_deletion_exclusion_and_rejects_stale_revision`
驗證影片獨立排除、精確名稱比對、解除排除、版本與並行寫入衝突、失敗復原及 API 契約。
均使用獨立暫存資料，不呼叫真實 AI 模型。

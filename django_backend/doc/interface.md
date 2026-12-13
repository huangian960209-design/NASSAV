# 接口文档（概要）

## 觀看洞察

端點沿用操作者 session 與 CSRF，前綴 `/nassav/api/insights`。

| 方法與路徑                                      | 用途                                                                                     |
| ----------------------------------------------- | ---------------------------------------------------------------------------------------- |
| `GET/PATCH /settings`                           | enabled、generation、raw_retention_days、weights；provider 固定 rules                    |
| `POST /events`                                  | `{generation, events:[{id,session,target,kind,at,payload}]}`，UUID 去重，每批最多 100 個 |
| `GET /overview?start=YYYY-MM-DD&end=YYYY-MM-DD` | summary、videos、people、tags、timeline、hours、segments、分析及成就                     |
| `GET/POST /recap/{year}`                        | GET 讀取或預覽；POST 保存已結束年度快照；今年保持即時預覽                                |
| `POST /highlights`                              | `{start,end}`，確認後以既有收藏服務建立熱門片段清單                                      |
| `GET/DELETE /data`                              | JSON 匯出／清除洞察並暫停記錄；保留影片、進度與收藏                                      |

`target` 使用原番號或 `x:{id}`，一般操作可使用 `library`。
`at` 為 Unix 毫秒；觀看區間的 `payload` 包含 `start/end/elapsed/rate`，SEEK 另含 `skipped`。
事件驗證、資料邊界及限制見 [觀看洞察設計](video-insights.md)。

## 可選 MCP 端點

獨立 MCP 行程提供 Streamable HTTP `/mcp`，專用 Bearer 認證，包含搜尋、
影片詳情、最近觀看、累計統計、收藏偏好與影片庫狀態六個唯讀工具。
不掛載於既有 `/nassav/api`，不接受 Django session 作為認證。
參數、回傳欄位及部署方式見 [MCP 串接](mcp-connector.md)。

## 桌面详情编辑与跳转

来源页面有效但媒体 CDN 回传 UserDisable 时，内部来源错误记录为 410，
资源接口以 404 并附上「來源 CDN 已停用媒體」说明，不误报为 Cookie 失效。
MissAV 支持外部演员／分类列表适配，supported_sources 会随接口元数据返回。
映射的列表 URL 仅在 HTTPS、同配置域名及对应列表路径下使用，否则由配置域名构造 URL。

资源列表 `downloaded_feed=true` 或 `anchor_avid` 启用已下载直向清单：按保存时间降序、
空时间置后、番号稳定排序；未指定 page 时定位到锚点所在页，返回 anchor_found、
anchor_offset 及当前页内 anchor_index。无效厂商 ID 返回空列表，has_rating=false 正确筛选未评分。

恢复接入既有演员资料（`GET/PUT /api/actors/{id}/profile`）、头像上传／移除
（`POST/DELETE /api/actors/{id}/avatar`）、筛选选项（`GET /api/actors/facets`）
及姓名候选（`GET /api/actors/match?name=`）。列表包含 profile，并处理 cup_size、age、height 筛选。
清单 API 使用既有 `/api/collections`、`/{id}`、`/{id}/items`、`/{id}/items/reorder`
及 `/api/resource/collection-membership?avid=` 入口，沿用登录权限及既有数据结构。
状态更新同时接受 playback_position_seconds、increment_watch_count、reset_playback_position
及 client_updated_at（毫秒）；旧设备进度不会覆盖新进度，返回 stale 标记。

分类写入前统一为台湾繁体（OpenCC `s2tw`），复用既有繁体分类 ID；只有简体
分类时保留该 ID 并正规化名称。含假名的日文分类保持原文，不推断同义词。
抓取、HTML 补录及手动分类编辑共用此规则，分类搜索支持繁简输入。

演员写入、补录及手动编辑共用明确姓名／括号别名匹配，唯一命中时复用既有 ID；
演员搜索同时识别中文名、英文名及有效来源别名。歧义姓名不自动归并。
厂商搜索优先选择 Unicode 正规化、忽略空白及大小写后完整相同的名称，避免
`FALENO TUBE` 跳转到 `FALENO TUBE原作コラボ`；没有完整命中时保留模糊搜索。

`PATCH /api/resource/{avid}/status` 接受 `watched`、`is_favorite`、`rating`（0–4）、
`user_note`、`region`、`translated_title` 及制作字段 `actors`、`genres`、`director`、
`studio`、`label`、`series`、`original_work_url`。先验证全部输入，再在事务内保存，
无效字段不会造成部分写入；返回当前用户字段及制作资讯，手动制作字段在刷新后保留。
详情与列表响应同时包含地区、评价及备注。

`GET /api/publishers`、`GET /api/series` 支持 `search`、`id`、分页及排序，供详情页点击
厂商／系列后查找对应分组。`GET /api/resources/regions` 返回当前资源筛选范围内的非空地区，
不叠加当前 `region` 选项；`GET /api/resource/{avid}/related` 返回既有本地关联作品算法结果。

MissAV 下载通过独立 HLS 适配器下载分段并用 FFmpeg 转封装，保持播放页 Origin/Referer，
不向 CDN 发送其他网域的 Cookie。遇到流地址 403 时只重新解析一次再重试。
其他来源继续使用 N_m3u8DL-RE，输出解码容忍非 UTF-8 字节，避免日志编码导致下载中止。

MissAV 新增或刷新且启用刮削时，会从已取得的详情页补齐外部元数据刮削器未返回的
发行日期、类别／标签、制作商、发行商、系列及演员。仅解析详情信息区；不会把导航
或推荐影片的类别混入，也不会以 FC2 等番号前缀推断厂商。已有手动制作信息优先保留。
接口与数据库结构不变。

本文档为工程提供简明接口说明，包含新增的预览、缩略图、批量与条件请求支持，便于前端对接与自动化测试。

说明：所有 API 使用统一 envelope 响应格式：

```json
{ "code": <number>, "message": "...", "data": <any>, "pagination"?: {...} }
```

HTTP 状态码仍与语义保持一致（200/201/404/500 等），`code` 为项目内业务码（0/200 表示成功，其他为错误或非标准语义，组件应基于 `code` 与 `message` 做友好提示）。

---

## 访问与会话（P1）

目标为经同源 HTTPS 反向代理访问的单用户会话。所有已启用的 Django 超级管理员账号（`is_superuser=True`）及旧版 `NASSAV_OPERATOR_USERNAME` 配置账号（默认 `nassav`）均可访问业务数据；账号必须处于启用状态。首次部署且尚未建立任何管理员账号时，浏览器可直接在前端页面自由设定用户名与密码完成初始化。浏览器先调用公开的会话接口取得 CSRF cookie，再完成初始化或登录。所有 `/nassav/api/` 业务端点统一要求管理员账号的有效 session；匿名请求返回 HTTP 401，其他账号返回 HTTP 403。跨站请求不开放 CORS。

| 访问级别 | 端点                                                                                             | 规则                                                                                          |
| -------- | ------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------- |
| 公开     | `GET /nassav/api/auth/session`                                                                   | 返回 `data.authenticated`、`data.username`、`data.setup_required`、`data.profiles`（头像列表），并签发 CSRF cookie |
| 公开写入 | `POST /nassav/api/auth/setup`                                                                    | JSON `{"username":"…","password":"…","avatar_color":"…"}`；需要 CSRF；仅当系统尚无管理员时可建立首个超级管理员并自动登录（已存在时返回 409） |
| 公开写入 | `POST /nassav/api/auth/login`                                                                    | JSON `{"username":"…","password":"…"}`；需要 CSRF；仅管理员账号可登录业务应用                 |
| 登录写入 | `POST /nassav/api/auth/logout`                                                                   | 需要 operator session 与 CSRF；注销后旧 session 不能再读写或接收任务事件                      |
| 登录读写 | `GET/POST /nassav/api/auth/profiles`                                                             | 需要 operator session（写操作需 CSRF）；列出所有共用媒体库的管理员头像，或新增管理员账号      |
| 登录写入 | `PATCH/DELETE /nassav/api/auth/profiles/{user_id}`                                               | 需要 operator session 与 CSRF；修改指定使用者名称/头像颜色/密码，或删除其他使用者（不可删除自己或最后一位管理员） |
| 登录可读 | `/nassav/api/` 下所有业务 GET，包括 Cookie、设置、资源、推荐、下载及任务状态                     | 只允许 operator；抓取任务 `GET /resource/jobs/{task_id}` 仍额外要求 `X-Resource-Job-Token`    |
| 登录可写 | `/nassav/api/` 下所有业务 POST/PUT/PATCH/DELETE，包括 Cookie、设置、资源删除、推荐重置与任务提交 | 只允许 operator，并通过 Django SessionAuthentication 验证 CSRF                                |
| 登录实时 | `WS /nassav/ws/tasks/`                                                                           | 握手前验证合法 Host、同源 Origin 和 operator session；注销或过期后不再发送事件                |
| 仅内部   | `GET /healthz`                                                                                   | 仅 Compose 内部探针；网关不转发                                                               |

会话接口响应使用本页统一 envelope。登录错误为 401，CSRF 或 Origin 校验失败为 403。浏览器请求需带 session cookie，写请求需带 `X-CSRFToken`；前端 Axios 自动处理。WebSocket 使用页面的 `ws://` 或 `wss://` 同源地址，不能使用跨站 Origin。代理必须保留原始 Host（含非标准端口）并传入可信的 `X-Forwarded-Proto`；Django `ALLOWED_HOSTS` 只校验 Host，不替代身份验证。

---

## 内部健康检查

`GET /healthz` 检查 SQLite 与 Redis，返回 `{"status":"ok"}` 或 HTTP 503 的 `{"status":"unavailable"}`。此端点仅用于 Compose 内部就绪检查；网关不转发它，也不代表外部抓取源可用。

## OpenAPI 文档

项目已启用基于 drf-spectacular 的 OpenAPI 支持，可通过以下端点访问：

- Swagger UI：`/nassav/docs`
- OpenAPI Schema：`/nassav/openapi`

示例：

```bash
curl "http://localhost:9790/nassav/openapi" | head
```

如需离线生成文档文件，可执行：

```bash
cd django_backend && uv run python scripts/generate_openapi.py
```

生成结果默认写入：`django_backend/doc/openapi.yaml`。

---

## 获取用户设置

- 方法：GET
- 路径：`/nassav/api/setting`
- 功能：获取用户前端显示配置
- 返回示例：

```json
{
  "code": 200,
  "message": "success",
  "data": {
    "enable_avatar": "true",
    "display_title": "translated_title",
    "search_result_display_style": "grid"
  }
}
```

**配置项说明**：

- `enable_avatar`: 是否显示演员头像（`"true"` 或 `"false"`）
- `display_title`: 前端显示哪个标题字段
  - `"original_title"`: 显示原始日语标题
  - `"source_title"`: 显示下载源标题
  - `"translated_title"`: 显示翻译后的中文标题（默认）
- `search_result_display_style`: 推荐页搜索结果展示样式
  - `"grid"`: 标准网格布局（默认）
  - `"masonry"`: 两列瀑布流布局
- `actor_name_language`: 女優名字顯示語言
  - `"ja"`: 顯示日文名（預設）
  - `"zh"`: 顯示中文名；沒有中文名時改顯示日文名
- `reel_highlight_seconds`: 手機劇院每段精華長度
  - `"20"`: 20 秒
  - `"40"`: 40 秒
  - `"60"`: 1 分鐘
  - `"300"`: 5 分鐘（預設）
  - `"full"`: 完整播放整部影片
- `reel_time_display`: 手機劇院底部時間
  - `"remaining"`: 顯示這段還剩幾秒（預設）
  - `"elapsed"`: 顯示這段已播幾秒
- `reel_feed_source`: 隨機播放的來源
  - `"library"`: 只播資源庫（預設）
  - `"x"`: 只播 X
  - `"both"`: 資源庫和 X 一起播
- `reel_auto_advance`: 隨機播放這一段結束後是否自動換下一部
  - `"false"`: 停在這一段（預設）
  - `"true"`: 自動播放下一部

**配置文件自动重载**：

- 配置存储在 `config/user_settings.ini` 文件中
- 系统会自动检测配置文件的修改时间
- 当检测到文件被外部修改时，会自动重新加载配置
- 这确保了即使手动编辑配置文件，API 也能返回最新的设置

---

## 儲存用量統計

- 方法：GET
- 路径：`/nassav/api/storage/stats`
- 功能：供設定頁「儲存資料」使用；回傳資源目錄各子目錄占用空間，以及磁碟上 `video/*.mp4` 列表（分頁）。
- 查询参数：
  - `page`：影片列表页码，默认 `1`
  - `page_size`：每页条数，默认 `50`，最大 `200`
  - `sort`：`size_desc`（默认，按容量降序）或 `name_asc`（按番号升序）
- 返回示例（节选）：

```json
{
  "code": 200,
  "message": "success",
  "data": {
    "overview": {
      "resource_root": "/app/resource",
      "video_dir": "E:/NASSAV/video",
      "total_gb": 12.34,
      "other_total_gb": 1.34,
      "video_total_gb": 11.0,
      "video_file_count": 42,
      "categories": [
        {
          "id": "video",
          "label": "影片",
          "path": "/app/resource/video",
          "file_count": 42,
          "size_bytes": 11811160064,
          "size_gb": 11.0
        }
      ]
    },
    "videos": {
      "items": [
        {
          "avid": "ABC-123",
          "filename": "ABC-123.mp4",
          "path": "/host/videos/ABC-123.mp4",
          "size_bytes": 1073741824,
          "size_gb": 1.0
        }
      ],
      "total": 42,
      "page": 1,
      "page_size": 50,
      "pages": 1
    }
  }
}
```

影片路径显示规则与 `GET /nassav/api/downloads/abspath` 一致：若配置 `VIDEO_HOST_DIR` 则返回宿主机目录下的文件名路径，并可拼接 `config.FilePathPrefix`。`overview.video_dir` 与「影片」分类的 `path` 使用相同显示规则。

---

## 影片下載目錄設定

X 影片 HTML 匯入的內文會移除 `t.co` 與 X/Twitter 貼文網址；原始貼文連結留在 HTML 獨立連結中，其他外部網址仍保留。手動修改過的內文不由重新掃描覆蓋。

- 方法：GET / PUT
- 路径：`/nassav/api/storage/paths`
- 功能：讀取或更新本機影片下載目錄，以及 X 影片掃描目錄。PUT 可只帶其中一個欄位。影片目錄會寫入 `django_backend/.env`、`NASSAV_ENV_PATH` 與倉庫根目錄 `.env`（若存在）中的 `NASSAV_VIDEO_DIR`、`VIDEO_HOST_DIR`（Compose 另寫 `NASSAV_VIDEO_HOST_DIR`），並建立目錄；**API 與 download worker 需重啟後新的下載路徑才會生效**。X 影片目錄寫入 `NASSAV_XVIDEO_DIR` 與設定檔 `Storage.XVideoDir`，目前行程會立即改用新目錄，下次掃描即生效。縮圖與推文 HTML 目錄沿用 `NASSAV_XVIDEO_META_DIR` 或 `Storage.XVideoMetaDir`，省略時為 `resource/xvideo_cover/`。
- PUT Body：

```json
{ "video_dir": "E:/NASSAV/video", "xvideo_dir": "E:/NASSAV/xvideo" }
```

- PUT 返回（节选）：`video_dir`、`xvideo_dir`、`updated_files`、`requires_restart`（僅更新 X 影片目錄時為 `false`）

---

## 更新用户设置

- 方法：PUT
- 路径：`/nassav/api/setting`
- 功能：更新用户前端显示配置
- 请求 Body（支持部分更新）：
  - `enable_avatar`: `"true"` 或 `"false"`（可选）
  - `display_title`: `"original_title"` | `"source_title"` | `"translated_title"`（可选）
  - `search_result_display_style`: `"grid"` | `"masonry"`（可选）
  - `actor_name_language`: `"ja"` | `"zh"`（可选）
  - `reel_highlight_seconds`: `"20"` | `"40"` | `"60"` | `"300"` | `"full"`（可选，預設 `"300"`）
  - `reel_time_display`: `"elapsed"` | `"remaining"`（可选，預設 `"remaining"`）
  - `reel_feed_source`: `"library"` | `"x"` | `"both"`（可选，預設 `"library"`）
  - `reel_auto_advance`: `"true"` | `"false"`（可选，預設 `"false"`）

示例请求：

```json
PUT /nassav/api/setting
{
  "enable_avatar": "false",
  "display_title": "translated_title",
  "search_result_display_style": "masonry"
}
```

返回示例：

```json
{
  "code": 200,
  "message": "设置已更新",
  "data": {
    "enable_avatar": "false",
    "display_title": "translated_title",
    "search_result_display_style": "masonry"
  }
}
```

错误响应示例（无效值）：

```json
{
  "code": 400,
  "message": "参数验证失败",
  "data": {
    "display_title": ["display_title 必须是 original_title, source_title, translated_title 之一"]
  }
}
```

---

## 获取可用下载源列表

- 方法：GET
- 路径：`/nassav/api/source/list`
- 功能：返回所有可用的下载源名称列表
- 返回示例：

```json
{
  "code": 200,
  "message": "success",
  "data": ["missav", "javbus", "javdb"]
}
```

---

## 获取源 Cookie 列表

- 方法：GET
- 路径：`/nassav/api/source/cookie`
- 功能：获取所有已设置的源 Cookie 配置列表
- 返回字段：
  - `source`: 源名称
  - `cookie`: Cookie 内容
  - `mtime`: 最后更新时间（ISO 8601 格式）

返回示例：

```json
{
  "code": 200,
  "message": "success",
  "data": [
    {
      "source": "missav",
      "cookie": "user_uuid=...; remember_web_...",
      "mtime": "2026-01-03T12:16:13.547333+08:00"
    },
    {
      "source": "jable",
      "cookie": "PHPSESSID=...",
      "mtime": "2026-01-02T20:52:00.122665+08:00"
    }
  ]
}
```

---

## 设置源 Cookie

- 方法：POST
- 路径：`/nassav/api/source/cookie`
- 功能：为指定源设置 Cookie（手动设置或自动获取）
- 请求 Body：
  - `source`: 源名称（必填）
  - `cookie`: 手动设置的 cookie 字符串（可选）
  - `auto`: 是否自动获取 cookie（boolean，可选）

示例请求：

```json
// 手动设置 Cookie
POST /nassav/api/source/cookie
{
  "source": "missav",
  "cookie": "your-cookie-string"
}

// 自动获取 Cookie
POST /nassav/api/source/cookie
{
  "source": "missav",
  "cookie": "auto"
}
```

返回示例：

```json
{
  "code": 200,
  "message": "Cookie 设置成功",
  "data": {
    "source": "missav",
    "cookie_set": true
  }
}
```

---

自动获取 MissAV Cookie 时，已启用的浏览器提供方先获取并校验首页，再保存适用于目标域名的 Cookie；无可用 Cookie 或页面无效时返回失败，已有值保持不变。手动 Cookie CRUD 的请求和响应结构不变，直连请求仍可使用手动 Cookie。Cookie 保存成功不代表浏览器服务持续可用，也不代表播放清单或媒体下载成功。

## 清除源 Cookie

- 方法：DELETE
- 路径：`/nassav/api/source/cookie`
- 参数：
  - `source`: 源名称（必填，Query 参数）
- 功能：清除指定源的 Cookie（设为空字符串）

示例请求：

```json
DELETE /nassav/api/source/cookie?source=missav
```

返回示例：

```json
{
  "code": 200,
  "message": "Cookie 已清除",
  "data": {
    "source": "missav",
    "cookie_set": false
  }
}
```

---

## 推荐系统接口

推荐系统的完整设计、分层职责与调用流程见：

- [`recommendation.md`](./recommendation.md)

当前推荐接口为 demo 级实现，主要基于本地库中高频演员/类别与 Jable 页面或搜索结果做轻量召回和排序。

### 获取推荐结果

- 方法：GET
- 路径：`/nassav/api/recommendations`
- 功能：统一推荐入口
- 支持 Query 参数：
  - `strategy`：推荐策略标识，默认 `local_preference`（当前仅此一项）
  - `type_preference`：种子类型偏好，`actor_heavy | balanced | genre_heavy`
  - `actor_preference`：演员偏好，`familiar | balanced | rare`
  - `genre_preference`：类别偏好，`familiar | balanced | rare`
  - `limit`：返回数量，默认 `12`
  - `per_seed_limit`：每个 seed 的召回上限，默认 `12`
  - `actor_seed_limit`：演员种子数量，默认 `5`
  - `genre_seed_limit`：类别种子数量，默认 `5`
  - `exclude_existing`：是否过滤本地已存在资源，默认 `true`
  - `avoid_recent_recommendations`：是否尽量避开最近同配置已经推荐过的结果，默认 `true`
  - `recent_snapshot_limit`：回看最近多少次同配置推荐，默认 `3`
  - `recent_item_limit`：最多读取多少条历史推荐 `avid`，默认 `36`
  - `include_hot_board`：是否将 Jable 热榜候选并入召回池，默认 `true`
  - `include_latest_updates`：是否将 Jable 最近更新候选并入召回池，默认 `true`
  - `discovery_limit`：热榜/最近更新总共最多补充多少条候选，默认 `12`
  - `detail_enrichment_limit`：每轮最多为多少个候选抓取详情页补充 actor/genre 元数据，默认 `24`；默认用于 discovery 候选，开启 seed 黑名单时也用于已命中 seed 的候选做详情级黑名单兜底
  - `force_refresh_external`：是否强制外部源跳过搜索缓存并重新抓取，默认 `false`

示例请求：

```json
GET /nassav/api/recommendations?strategy=local_preference&type_preference=balanced&actor_preference=rare&genre_preference=balanced&limit=12&exclude_existing=true
```

返回示例：

```json
{
  "code": 200,
  "message": "success",
  "data": {
    "items": [
      {
        "avid": "ABC-123",
        "title": "Result Title",
        "detail_url": "https://jable.tv/videos/abc-123/",
        "cover_url": "https://assets-cdn.jable.tv/...",
        "source": "Jable",
        "snapshot_id": 12,
        "score": 8.5,
        "reasons": ["命中高频actor: Alice"],
        "raw_metrics": {
          "views": 123456,
          "likes": 789,
          "duration": "01:55:12"
        }
      }
    ],
    "seeds": [
      {
        "seed_type": "actor",
        "value": "Alice",
        "weight": 5.0,
        "source": "local_top_actor",
        "resource_count": 12
      }
    ],
    "summary": {
      "seed_count": 1,
      "item_count": 1
    },
    "meta": {
      "recommender": "jable_page_lookup",
      "strategy": "local_preference",
      "snapshot_id": 12,
      "request_fingerprint": "e6fd...",
      "recommender_detail": {
        "id": "jable_page_lookup",
        "name": "Jable Page Lookup",
        "description": "优先通过 Jable actor/genre 映射页召回，回退到搜索页。"
      },
      "strategy_detail": {
        "id": "local_preference",
        "name": "Local Preference",
        "description": "基于本地高频演员与类别的 Jable 搜索推荐 demo。",
        "parameter_profile": [
          {
            "title": "新鲜感控制",
            "items": [
              {
                "key": "fresh_bonus",
                "value": 0.7,
                "meaning": "近期历史未出现的候选加分。"
              }
            ]
          }
        ]
      },
      "effective_request": {
        "limit": 12,
        "per_seed_limit": 12,
        "actor_seed_limit": 5,
        "genre_seed_limit": 5,
        "seed_types": ["actor", "genre"],
        "exclude_existing": true,
        "random_seed": 123456789,
        "avoid_recent_recommendations": true,
        "recent_snapshot_limit": 3,
        "recent_item_limit": 36,
        "include_hot_board": true,
        "include_latest_updates": true,
        "discovery_limit": 12,
        "detail_enrichment_limit": 24,
        "type_preference": "balanced",
        "actor_preference": "rare",
        "genre_preference": "balanced",
        "force_refresh_external": false
      },
      "history_context": {
        "recently_recommended_count": 12,
        "recent_history_candidate_count": 18,
        "filtered_history_count": 4
      },
      "learning_context": { "feedback_count": 6, "learned_avid_count": 0, "learned_seed_count": 0 }
    }
  }
}
```

### 获取推荐器与策略选项

- 方法：GET
- 路径：`/nassav/api/recommendations/options`
- 功能：返回可用推荐器、策略和默认值，供前端动态渲染选择区

补充说明：

- 当最近推荐过滤后剩余候选少于请求 `limit` 时，系统会用近期已推荐过但得分较低的候选补齐返回数量，避免第三次、第四次连续刷新时结果明显缩水。
- 如果当前高位演员/类别种子召回到的候选不足，或者这些候选大多已在近期推荐中出现，系统会自动继续下探到排名更靠后的演员/类别种子补召回。
- 演员种子会自动展开常见别名（例如括号内别名），用于提升 Jable 搜索召回率。
- `include_hot_board=true` 时会把 Jable 热榜 async block 的今日 / 本周 / 本月 / 全部四档榜单作为 discovery 候选源；`include_latest_updates=true` 时会把 `/latest-updates/` 作为 discovery 候选源，两者都会带上来源标签参与轻量加分排序。
- discovery 候选会在 `detail_enrichment_limit` 范围内尝试抓取详情页 actor/genre 元数据；若详情命中本轮种子，会补充 `matched_seeds` 并参与 seed 加分。开启 seed 黑名单时，已命中 seed 的候选也会在该限制内补详情，用于按 Jable 详情页中的 tag/category slug 做兜底过滤。
- `like` / `dislike` 是偏好反馈，只影响 actor/genre seed 的后续排序；AVID 级过滤由资源黑名单接口负责。
- `strategy_detail.parameter_profile` 会返回每个策略参数的实际值和参数含义，前端可直接用于“策略参数说明”展示。

### 获取推荐效果概览

- 方法：GET
- 路径：`/nassav/api/recommendations/metrics`
- 功能：返回当前推荐历史、重复率、反馈计数和黑名单数量等概览，用于调参和验证推荐效果。

### 提交推荐反馈

- 方法：POST
- 路径：`/nassav/api/recommendations/feedback`
- 功能：记录推荐项反馈
- 请求体：
  - `snapshot_id`：该推荐项所属快照 ID
  - `avid`：推荐项资源编号
  - `feedback`：`like | dislike | clear`

示例请求：

```json
POST /nassav/api/recommendations/feedback
{
  "snapshot_id": 12,
  "avid": "ABC-123",
  "feedback": "like"
}
```

说明：

- `like` 会累计到命中的 actor / genre seed，作为后续排序的正反馈。
- `dislike` 会累计到命中的 actor / genre seed，作为后续排序的负反馈。
- `clear` 会取消该推荐项现有反馈，并按差异回退 actor / genre seed 的反馈计数。
- 若需要后续直接过滤某个 AVID，应同时调用资源黑名单接口。

### 管理推荐黑名单

#### 演员 / 类别黑名单

- 方法：POST / DELETE
- 路径：`/nassav/api/recommendations/seed-block`
- 功能：手动屏蔽或取消屏蔽库内 actor / genre

示例请求：

```json
POST /nassav/api/recommendations/seed-block
{
  "seed_type": "actor",
  "id": 12,
  "reason": "manual"
}
```

```json
DELETE /nassav/api/recommendations/seed-block
{
  "seed_type": "genre",
  "id": 5
}
```

#### 资源黑名单

- 方法：GET / POST / DELETE
- 路径：`/nassav/api/recommendations/avid-blocklist`
- 功能：查看、添加、删除 AVID 级资源黑名单

`GET` Query 参数：

- `page`
- `page_size`
- `search`：按 `avid` 过滤

示例请求：

```json
POST /nassav/api/recommendations/avid-blocklist
{
  "avid": "ABC-123",
  "reason": "manual"
}
```

```json
DELETE /nassav/api/recommendations/avid-blocklist
{
  "avid": "ABC-123"
}
```

返回示例：

```json
{
  "code": 200,
  "message": "success",
  "data": {
    "snapshot_id": 12,
    "avid": "ABC-123",
    "feedback": "dislike",
    "feedback_value": -1
  }
}
```

### 清空推荐状态

- 方法：POST
- 路径：`/nassav/api/recommendations/reset`
- 功能：清空推荐快照、推荐项和反馈记录；默认保留 AVID 黑名单与手动 seed 屏蔽。
- 请求体：
  - `preserve_blocklist`：是否保留黑名单，默认 `true`；传 `false` 时同时清空 AVID 黑名单和 seed 屏蔽画像。

返回示例：

```json
{
  "code": 200,
  "message": "success",
  "data": {
    "preserve_blocklist": true,
    "snapshot_count": 12,
    "item_count": 144,
    "feedback_count": 8
  }
}
```

### 获取推荐封面代理缓存

- 方法：GET
- 路径：`/nassav/api/recommendations/cover`
- Query 参数：
  - `url`：原始推荐封面地址
- 功能：后端代理并缓存推荐封面，避免前端直接访问受限站点资源

### 兼容 demo 接口

- 方法：GET
- 路径：`/nassav/api/recommendations/demo`
- 功能：兼容旧的 demo 调用方式，当前内部仍走统一 `RecommenderManager`

---

## 资源列表（服务端过滤/搜索/排序/分页）

- 方法：GET
- 路径：`/nassav/api/resources`
- 支持 Query 参数：
  - `status`：`downloaded|pending|all`（等同于 file_exists）
  - `file_exists`：`true|false`。与 `status` 同时出现时各自生效，可和喜爱、观看等条件一起用
  - `watched`：`true|false`（按观看状态过滤）
  - `is_favorite`：`true|false`（按喜爱状态过滤）
  - `has_rating`：`true|false`（是否已有 1–4 星评价）
  - `min_rating`：`1–4`（最低星级，含）
  - `search`：进阶搜索字符串（空格为 AND；`-关键词` 排除；`#类别` / `genre:名称` 类别；`actor:名称` 演员；`publisher:名称` 发行商；引号包裹短语）。普通关键词会匹配 `avid`、各标题字段与 `user_note`
  - `sort_by`：`avid|release_date|metadata_create_time|metadata_update_time|video_create_time|last_watched_time|source|rating`
  - `order`：`asc|desc`
  - 按 `video_create_time` 排序时只返回已下载的资源；按 `last_watched_time` 排序时只返回播放过（`last_watched_at` 非空）的资源，供首页「继续观看」使用。
  - 按 `release_date` 排序时，空白或未填的发行时间视为最早发行：升序排在最前，降序排在最后。相同发行时间再按编号升序。
  - `page`、`page_size`
  - `downloaded_feed`：`true` 時改為手機劇院的已下載直向清單。只含 `file_exists=true`，依 `video_saved_at` 新到舊（沒有下載時間的排在最後），相同時間再依 `avid` 升序。這個排序不會套用一般 `video_create_time`「略過沒有下載時間」的規則。
  - `anchor_avid`：在上述直向清單中定位番號。省略 `page` 時直接回傳該片所在頁；同時帶 `page` 時仍回指定頁，方便往前後頁載入。分頁額外欄位：`anchor_found`、`anchor_index`（該回傳頁內的 0-based 索引，不在此頁則為 null）、`anchor_offset`（全清單 0-based 順位，找不到則為 null）。番號未下載或不存在時 `anchor_found=false`，並回第一頁。只帶 `anchor_avid`、不帶 `downloaded_feed` 時也會走同一份清單。
  - `source`：逗号分隔的源列表
  - `actor`：按演员过滤。可传演员 ID（精确匹配）或名称（模糊匹配）。逗号分隔多个值时，符合其中任一即保留
  - `genre`：按类别过滤。可传类别 ID（精确匹配）或名称（模糊匹配）。逗号分隔多个值时，默认符合其中任一即保留
  - `genre_match`：多个类别的组合方式。`any` 为联集（默认），`all` 为交集，资源须同时符合每一个类别
  - `publisher`：按发行商过滤。可传发行商 ID（精确匹配）或名称（模糊匹配）。逗号分隔多个值时，符合其中任一即保留
  - `series`：按系列过滤。可传系列 ID 或名称。逗号分隔多个值时，符合其中任一即保留
  - `region`：按用户手动填写的地区精确过滤。省略、空字符串或 `all` 表示全部地区。逗号分隔多个地区时，符合其中任一即保留
  - `cast_size`：按作品人数过滤。`solo` 只保留恰好一位演员的作品，`multi` 只保留两位及以上演员的作品。省略或其他值表示不限人数。人数按作品上的全部演员计算，不会被 `actor` 条件收成 1

示例请求：

```json
GET /nassav/api/resources?status=pending&sort_by=metadata_create_time&order=desc&page=1&page_size=18
GET /nassav/api/resources?watched=true                       # 已观看的资源
GET /nassav/api/resources?is_favorite=true                   # 已喜爱的资源
GET /nassav/api/resources?actor=1                           # 按演员 ID 过滤
GET /nassav/api/resources?actor=桥本                         # 按演员名称模糊匹配
GET /nassav/api/resources?genre=中文字幕                      # 按类别名称模糊匹配
GET /nassav/api/resources?actor=1&genre=2&status=downloaded  # 组合过滤
GET /nassav/api/resources?region=日本                         # 只显示地区为「日本」的资源
GET /nassav/api/resources?actor=1&cast_size=solo             # 该演员的单人作品
GET /nassav/api/resources?cast_size=multi                    # 多人作品
```

## 资源地区选项

- 方法：GET
- 路径：`/nassav/api/resources/regions`
- 功能：返回当前其他筛选条件下、用户已填写的地区，供列表「所有地区 / 特定地区」下拉使用。
- Query 参数与资源列表相同，但会忽略 `region`、分页与排序，避免选项被当前地区选择收窄。
- 返回：`data.regions` 为去重后的地区字符串数组，按名称排序。未填写地区不会出现。

示例：

```http
GET /nassav/api/resources/regions
GET /nassav/api/resources/regions?actor=1&status=downloaded
```

```json
{
  "code": 200,
  "message": "success",
  "data": {
    "regions": ["日本", "韓國"]
  }
}
```

## 使用者收藏清单（与刮削类别分离）

- `GET /nassav/api/collections`：列出全部清单（含 `item_count`）。
- `POST /nassav/api/collections`：建立清单，body `{ "name": "待看", "description": "可选" }`。
- `GET /nassav/api/collections/{id}`：清单详情与条目（每条含 `position` 与 `resource` 摘要）。
- `PATCH /nassav/api/collections/{id}`：更新 `name` / `description` / `sort_order`。
- `DELETE /nassav/api/collections/{id}`：删除清单（不删除 AV 资源本身）。
- `POST /nassav/api/collections/{id}/items`：加入资源 `{ "avid": "ABC-123" }`；已存在时返回 `added: false`。X 影片使用 `{ "avid": "x:12" }`，與資源庫放在同一份清單。可加 `clip_start`、`clip_end`（秒）收藏一段精華；同一作品的不同片段可同時存在。
- `DELETE /nassav/api/collections/{id}/items?avid=` 或 body `{ "avid" }`：移除整部項目。body 帶 `clip_start`、`clip_end` 時只移除該片段。`avid` 為 `x:{id}` 時移除 X 影片。
- 清單詳情的 `resource.media_kind` 為 `"x"` 時，這筆是 X 影片，`resource.x_video_id` 是影片 id，`resource.creators` 是創作者。
- `PUT /nassav/api/collections/{id}/items/reorder`：body `{ "avids": ["B","A",...] }`，必须包含清单内全部 AVID。清單裡同一作品有多段精華時，不能只用番號排序。
- `GET /nassav/api/resource/collection-membership?avid=`：返回 `{ avid, collection_ids[], clips[] }`。`collection_ids` 只含整部作品；`clips` 為 `{ collection_id, clip_start, clip_end }`。

---

## 资源盲盒抽选（加權隨機）

- 方法：GET
- 路径：`/nassav/api/resources/random-pick`
- 说明：Query 参数与资源列表相同（不含 `sort_by` / `order` / `page`）；在符合筛选条件的资源池中做加權随机，权重偏向**未观看**、**已喜爱**、**较高评价（1–4 星）**与**已下载**。
- 可选：`pool_size`（默认 500，最大 2000）表示参与抽选的随机样本上限。
- 成功：`data` 为单条资源摘要，并附带 `pick_weight` 与 `pick_meta`（`total`、`pool_size`）。
- 无候选：`code=404`，`message` 说明当前筛选下无可抽选资源。

示例：

```http
GET /nassav/api/resources/random-pick?watched=false&status=downloaded
GET /nassav/api/resources/random-pick?actor=1&has_rating=true&pool_size=200
```

---

返回：`data` 为数组（资源摘要），响应内含 `pagination` 字段：

```json
{
  "code": 200,
  "message": "success",
  "data": [
    {
      "avid": "ABC-123",
      "original_title": "日语原标题",
      "source_title": "下载源标题",
      "translated_title": "中文翻译标题",
      "source": "missav",
      "release_date": "2025-01-01",
      "duration": 7200,
      "has_video": true,
      "watched": false,
      "is_favorite": true,
      "rating": 3,
      "playback_position_seconds": 1830,
      "watch_count": 2,
      "last_watched_at": 1704074400,
      "metadata_create_time": 1704067200,
      "metadata_update_time": 1704070800,
      "video_create_time": 1704070800,
      "genres": ["类别1", "类别2"],
      "actor_cards": [{ "id": 1, "name": "三上悠亜", "name_zh": "三上悠亞", "has_avatar": true }],
      "thumbnail_url": "/nassav/api/resource/cover?avid=ABC-123&size=medium&v=1704067200"
    }
  ],
  "pagination": { "total": 120, "page": 1, "page_size": 18, "pages": 7 }
}
```

- `actor_cards`：這部作品的女優。`name` 是日文名，`name_zh` 是中文名，`has_avatar` 為 true 時頭像在 `/nassav/api/actors/<id>/avatar`。手機劇院把第一列放在標題上方。

**标题字段说明**：

- `original_title`: Scraper（Javbus）获取的原始标题，通常为日语
- `source_title`: 下载源（MissAV/Jable 等）提供的标题
- `translated_title`: 由翻译器生成的中文标题
- 前端可根据需要选择显示哪个标题，或按优先级回退

---

## 演员列表（聚合统计）

- 方法：GET
- 路径：`/nassav/api/actors`
- 功能：返回所有演员及其作品数统计，支持分页、搜索和排序（包含头像信息）
- 支持 Query 参数：
  - `page`、`page_size`：分页参数（默认 page=1, page_size=20）
  - `order_by`：排序字段，`count`（作品数）或 `name`（演员名称），默认 `count`
  - `order`：排序方向，`asc`（升序）或 `desc`（降序），默认 `desc`
  - `search`：搜索关键词，模糊匹配演员名称
  - `id`：演员 ID，精确查询单个演员信息
  - `cup_size`：罩杯，例如 `D`。只比對有填罩杯的演員
  - `age`：年齡區間，每 5 歲一檔且對齊 5，例如 `20-24`（含 20 歲與 24 歲）。沒有生日的演員不會被選入
  - `height`：身高區間，每 5 公分一檔且對齊 5，例如 `160-164`（單位公分）。沒有身高的演員不會被選入

可選區間來自 `GET /nassav/api/actors/facets`，只列出已有作品、而且該欄有資料的區間。

示例请求：

```json
GET /nassav/api/actors?page=1&page_size=20&order_by=count&order=desc
GET /nassav/api/actors?search=桥本
GET /nassav/api/actors?id=1
GET /nassav/api/actors?order_by=name&order=asc
GET /nassav/api/actors?cup_size=D&age=20-24&height=160-164
```

## 演員篩選區間

- 方法：GET
- 路徑：`/nassav/api/actors/facets`
- 功能：提供演員庫篩選選項。罩杯為實際出現的值；年齡以 5 年、身高以 5 公分為一檔。

```json
{
  "code": 200,
  "message": "success",
  "data": {
    "cup_sizes": [{ "value": "D", "label": "D" }],
    "ages": [{ "value": "20-24", "label": "20–24 歲" }],
    "heights": [{ "value": "160-164", "label": "160–164 cm" }]
  }
}
```

## 演員中日文名對照

- 方法：GET
- 路徑：`/nassav/api/actors/match`
- 功能：把查詢姓名折成日文新字體與讀音後，找出庫內已有作品的同一位演員。可對上簡體、繁體、日文漢字與平假名，例如 `庵姬花` 對上 `庵ひめか`。
- Query 參數：
  - `name`：中文名或日文名
  - `name_en`：英文名，可省略

```json
GET /nassav/api/actors/match?name=庵姬花
```

回傳的 `data` 陣列欄位與演員列表相同，只包含對得上的演員。沒有對上時 `data` 為空陣列。

返回示例：

```json
{
  "code": 200,
  "message": "success",
  "data": [
    {
      "id": 1,
      "name": "桥本有菜",
      "resource_count": 85,
      "avatar_url": "https://www.javbus.com/pics/actress/abc_a.jpg",
      "avatar_filename": "abc_a.jpg",
      "is_blocked": false,
      "source_mapping": {
        "source_name": "jable",
        "source_seed_name": "桥本有菜",
        "source_seed_slug": "arina-hashimoto",
        "source_seed_url": "https://jable.tv/models/arina-hashimoto/",
        "aliases": ["Arina Hashimoto"]
      }
    },
    {
      "id": 2,
      "name": "三上悠亚",
      "resource_count": 72,
      "avatar_url": "https://www.javbus.com/pics/actress/xyz_a.jpg",
      "avatar_filename": "xyz_a.jpg",
      "is_blocked": true,
      "source_mapping": null
    }
  ],
  "pagination": {
    "total": 200,
    "page": 1,
    "page_size": 20,
    "pages": 10
  }
}
```

**说明**：

- `avatar_url`：演员头像原始URL（来自Javbus）
- `avatar_filename`：头像文件名（仅文件名，不含路径）
- 头像URL和文件名可能为 `null`（演员无头像或尚未刮削）
- `is_blocked`：是否已被加入推荐种子黑名单
- `source_mapping`：演员在外部源（当前为 jable）中的映射信息；没有映射时为 `null`

---

## 演员头像图片

- 路径：`/nassav/api/actors/<actor_id>/avatar`
- 路径参数：
  - `actor_id`：演员ID（整数）

### GET

- 功能：直接返回演员头像图片
- 返回：
  - HTTP 200：返回图片文件（Content-Type 依副档名推断，常见为 `image/jpeg`）
  - HTTP 404：演员不存在或无头像

示例：

```http
GET /nassav/api/actors/1/avatar
```

### POST（使用者自订封面）

- 功能：上传并覆盖该演员的头像（储存于 `resource/avatar/user_<id>.jpg`）
- Content-Type：`multipart/form-data`
- 表单字段：
  - `file`：图片文件（JPEG / PNG / WebP / GIF，最大 5 MB）
- 成功响应（envelope）：

```json
{
  "code": 200,
  "message": "success",
  "data": {
    "id": 1,
    "avatar_filename": "user_1.jpg",
    "avatar_url": "local://user-upload"
  }
}
```

### DELETE（清除使用者自订封面）

- 功能：仅当当前头像是使用者上传（`avatar_url` 为 `local://user-upload`）时，删除文件并清空 `avatar_url` / `avatar_filename`
- 成功时 `data.avatar_filename` 与 `data.avatar_url` 为 `null`

使用示例：

```html
<img src="/nassav/api/actors/1/avatar" alt="演员头像" />
```

---

## 演员个人资料

- 方法：PUT
- 路径：`/nassav/api/actors/<actor_id>/profile`
- 功能：手动写入演员中文名、英文名、生日、身材与收录数量。年龄、星座由生日计算，不接受直接写入。
- 未出现在请求体中的字段保持原值；字段值为 `null` 或空字串时清除。
- 演员列表与演员详情的 `profile` 对象使用同一结构。

可写字段：

- `name_zh` / `name_en`：中文名与英文名，最长 80 字；空字串表示清除
- `birthday`：`YYYY-MM-DD`，年份不早于 1900，且不能晚于今天
- `height_cm`：100–250
- `bust_cm` / `waist_cm` / `hip_cm`：40–200
- `cup_size`：1–4 个英文字母，保存时转为大写。已填写的字母优先保留；只有没填罩杯时，界面才用胸围 −（腰围 + 3.8）对照华歌尔罩杯级距做约略估算。3.8 cm 来自 2014–2016 日本女性下胸围与腰围的平均差。
- `catalog_work_count` / `catalog_photo_count`：0–100000

示例请求：

```json
PUT /nassav/api/actors/1/profile
{
  "birthday": "1988-05-24",
  "height_cm": 163,
  "bust_cm": 88,
  "waist_cm": 59,
  "hip_cm": 94,
  "cup_size": "E",
  "name_zh": "橋本有菜",
  "name_en": "Arina Hashimoto",
  "catalog_work_count": 262,
  "catalog_photo_count": 570
}
```

返回的 `data`：

```json
{
  "birthday": "1988-05-24",
  "age": 38,
  "zodiac": "雙子座",
  "height_cm": 163,
  "bust_cm": 88,
  "waist_cm": 59,
  "hip_cm": 94,
  "cup_size": "E",
  "name_zh": "橋本有菜",
  "name_en": "Arina Hashimoto",
  "catalog_work_count": 262,
  "catalog_photo_count": 570
}
```

校验失败返回 `code=400`，演员不存在返回 `code=404`。

---

## 演员详情（含外部源搜索）

- 方法：GET
- 路径：`/nassav/api/actors/<actor_id>/detail`
- 功能：返回演员详情与外部源搜索结果（已实现 `jable`、`missav`；`memo` 仍为占位）
- 路径参数：
  - `actor_id`：演员 ID（整数）
- 支持 Query 参数：
  - `source`：外部源名称，默认 `jable`；可选 `missav`
  - `page`、`page_size`：分页参数（默认 page=1, page_size=10）
  - `ordering`：排序字段，支持 `-views`（默认）、`views`、`-likes`、`likes`、`avid`、`-avid`、`source_title`、`-source_title`
  - `force_refresh`：是否强制跳过外部搜索缓存并重新抓取，默认 `false`
  - 后端每次请求默认只向外部源抓取 **1** 页列表（`fetch_pages=1`），再合并排序后按 `page_size` 分页返回，以缩短首次等待时间；翻页时按页码继续抓取对应外部页。

示例请求：

```json
GET /nassav/api/actors/1/detail?source=jable&page=1&page_size=10&ordering=-views
GET /nassav/api/actors/1/detail?source=jable&page=1&page_size=10&ordering=-views&force_refresh=true
GET /nassav/api/actors/1/detail?source=missav&page=1&page_size=10
```

返回示例：

```json
{
  "code": 200,
  "message": "success",
  "data": {
    "detail": {
      "id": 1,
      "name": "桥本有菜",
      "resource_count": 85,
      "avatar_url": "https://...",
      "avatar_filename": "abc_a.jpg"
    },
    "external_source": "jable",
    "external_meta": {
      "implemented": true,
      "message": "success",
      "ordering": "-views",
      "fetch_pages": 1,
      "cache": { "enabled": false, "hit": false, "force_refresh": false },
      "supported_sources": []
    },
    "external_results": [
      {
        "avid": "ABP-123",
        "source_title": "ABP-123 ...",
        "source": "Jable",
        "thumbnail_url": "https://...",
        "detail_url": "https://...",
        "metrics": { "views": 12345, "likes": 123 }
      }
    ]
  },
  "pagination": {
    "total": 20,
    "page": 1,
    "page_size": 20,
    "pages": 1
  }
}
```

说明：

- 当前采用用时获取（实时抓取）作为 Demo。
- 已预留缓存策略，后续可通过配置开启查询结果缓存。
- `missav`：优先使用 `ActorSourceMapping(source_name=missav)` 的 `source_actor_url`／`source_actor_slug` 打开女优列表；否则以演员名关键字搜索。MissAV 列表项通常不含播放量／收藏量，排序字段可能效果有限。
- 对于未实现的源（如 `memo`），接口返回 `implemented=false` 且 `external_results=[]`，不会影响详情页主信息。
- 成功响应的 `external_meta.supported_sources` 列出当前已实现的外部源（如 `jable`、`missav`）。

---

## 类别列表（聚合统计）

- 方法：GET
- 路径：`/nassav/api/genres`
- 功能：返回所有类别及其作品数统计，支持分页、搜索和排序
- 支持 Query 参数：
  - `page`、`page_size`：分页参数（默认 page=1, page_size=20）
  - `order_by`：排序字段，`count`（作品数）或 `name`（类别名称），默认 `count`
  - `order`：排序方向，`asc`（升序）或 `desc`（降序），默认 `desc`
  - `search`：搜索关键词，模糊匹配类别名称
  - `id`：类别 ID，精确查询单个类别信息

示例请求：

```json
GET /nassav/api/genres?page=1&page_size=20&order_by=count&order=desc
GET /nassav/api/genres?search=中文
GET /nassav/api/genres?id=1
GET /nassav/api/genres?order_by=name&order=asc
```

返回示例：

```json
{
  "code": 200,
  "message": "success",
  "data": [
    {
      "id": 1,
      "name": "中文字幕",
      "resource_count": 150,
      "is_blocked": false,
      "source_mapping": {
        "source_name": "jable",
        "source_seed_name": "中文字幕",
        "source_seed_slug": "chinese-subtitle",
        "source_seed_url": "https://jable.tv/tags/chinese-subtitle/",
        "aliases": ["Chinese Subtitle"]
      }
    },
    {
      "id": 2,
      "name": "人妻",
      "resource_count": 120,
      "is_blocked": true,
      "source_mapping": null
    }
  ],
  "pagination": {
    "total": 50,
    "page": 1,
    "page_size": 20,
    "pages": 3
  }
}
```

说明：

- `is_blocked`：是否已被加入推荐种子黑名单
- `source_mapping`：类别在外部源（当前为 jable）中的映射信息；没有映射时为 `null`

---

## 发行商列表（聚合统计）

- 方法：GET
- 路径：`/nassav/api/publishers`
- 功能：返回所有发行商及其作品数统计，支持分页、搜索和排序
- Query 参数与类别列表相同：`page`、`page_size`、`order_by`（`count`|`name`）、`order`、`search`、`id`

返回 `data[]` 项：`id`、`name`、`resource_count`

---

## 系列列表（聚合统计）

- 方法：GET
- 路径：`/nassav/api/series`
- 功能：依资源 `metadata.series` 聚合系列名称及作品数，支持分页、搜索和排序
- Query 参数与发行商列表相同：`page`、`page_size`、`order_by`（`count`|`name`）、`order`、`search`、`id`

返回 `data[]` 项：

- `id`：系列名称的稳定哈希 ID（用于路由与筛选）
- `name`：系列名称
- `resource_count`：作品数

资源列表筛选：Query 参数 `series` 可传上述 `id`（数字字符串）或系列名称（精确匹配 `metadata.series`）。逗号分隔多个值时，符合其中任一即保留。

---

## 类别详情（含外部源搜索）

- 方法：GET
- 路径：`/nassav/api/genres/<genre_id>/detail`
- 功能：返回类别详情与外部源搜索结果（已实现 `jable`、`missav`；`memo` 仍为占位）
- 路径参数：
  - `genre_id`：类别 ID（整数）
- 支持 Query 参数：
  - `source`：外部源名称，默认 `jable`；可选 `missav`（优先 `GenreSourceMapping(source_name=missav)` 的标签页，否则关键字搜索）
  - `page`、`page_size`：分页参数（默认 page=1, page_size=10；外部抓取策略同演员详情）
  - `ordering`：排序字段，支持 `-views`（默认）、`views`、`-likes`、`likes`、`avid`、`-avid`、`source_title`、`-source_title`
  - `force_refresh`：是否强制跳过外部搜索缓存并重新抓取，默认 `false`

示例请求：

```json
GET /nassav/api/genres/1/detail?source=jable&page=1&page_size=10&ordering=-views
GET /nassav/api/genres/1/detail?source=jable&page=1&page_size=10&ordering=-views&force_refresh=true
```

返回结构与演员详情接口一致，`data.detail` 对象改为类别信息（`id`、`name`、`resource_count`）。

---

## 资源详情预览（首屏）

- 方法：GET
- 路径：`/nassav/api/resource/{avid}/preview`
- 返回：`{ metadata, thumbnail_url }`，用于详情页首屏快速渲染。

示例：

```json
GET /nassav/api/resource/ABC-123/preview
```

返回（示例）：

```json
{
  "code": 200,
  "message": "success",
  "data": {
    "metadata": {
      "avid": "ABC-123",
      "original_title": "日语原标题",
      "source_title": "下载源标题",
      "translated_title": "中文翻译标题",
      "source": "missav",
      ...
    },
    "thumbnail_url": "/nassav/api/resource/cover?avid=ABC-123&size=small&v=1681234567"
  }
}
```

- 备注：`v` 参数为封面文件的 mtime（用于强缓存失效），前端可直接将 `thumbnail_url` 作为 `<img src>`。

---

## 资源元数据详情

- 方法：GET
- 路径：`/nassav/api/resource/metadata?avid=<AVID>`
- 功能：获取资源完整元数据（演员、类别、时长等）
- 说明：
  - 返回三个标题字段：`original_title`（日语）、`source_title`（下载源）、`translated_title`（中文）
  - `director`、`studio`、`label`、`series`、`actors`、`genres` 可在详情页手动修改。已手动修改的字段在重新整理时保留，未修改的字段仍随刮削更新
  - 若需要 m3u8 链接，请使用刷新接口获取
- 支持条件请求（ETag/Last-Modified），返回 304 节省带宽

返回字段：`avid`, `original_title`, `source_title`, `translated_title`, `source`, `region`, `release_date`, `duration`, `director`, `studio`, `label`, `series`, `actors[]`, `genres[]`, `original_work_url`, `file_exists`, `file_size`, `watched`, `is_favorite`, `rating`, `user_note`

---

## 资源相关作品（详情页）

- 方法：GET
- 路径：`/nassav/api/resource/{avid}/related`
- 查询参数：
  - `limit`（可选，默认 12，最大 24）：每个分组返回的上限
- 功能：基于本地库返回详情页「相关作品」分组，顺序固定为：同系列 → 同演员 → 同发行商 → 相似类别；各组之间会去重，且不含当前资源
- 说明：复用列表摘要序列化（与 `/api/resources` 卡片字段一致），优先返回已下载（`file_exists=true`）条目

响应 `data` 字段：

- `avid`：当前资源编号
- `sections[]`：分组列表
  - `id`：`series` | `actor` | `publisher` | `genre`
  - `title`：分组标题（中文）
  - `items[]`：资源摘要，含 `avid`、标题字段、`has_video`、`genres`、`thumbnail_url` 等
- `summary`：`section_count`, `item_count`, `per_section_limit`

---

## 资源用户状态（评价 / 备注 / 观看 / 收藏）

- 方法：PATCH
- 路径：`/nassav/api/resource/{avid}/status`
- 请求体（字段均可选，至少提供一个）：
  - `watched`：`boolean`
  - `is_favorite`：`boolean`
  - `rating`：`0–4` 整数（0 表示清除评价）
  - `user_note`：字符串，最长 10000 字符；支持 `[12:34]`、`1:05:10` 等形式的时间戳
  - `region`：字符串，最长 64 字符；用户手动填写的地区，传空字符串可清除
  - `translated_title`：字符串，最长 1024 字符；手动覆盖翻译标题（写入后 `translation_status` 为 `completed`，清空则为 `skipped`）
  - `actors`：字符串数组，或用顿号、逗号、换行分隔的字符串；最多 30 个，单个名字最长 200 字符。传入后替换该资源的演员关联，空数组表示清除
  - `genres`：同上，最多 40 个，单个名字最长 100 字符
  - `director`：字符串，最长 200 字符；空字符串表示清除
  - `studio`：制作商，字符串，最长 200 字符；空字符串表示清除
  - `label`：发行商，字符串，最长 200 字符；空字符串表示清除，并替换发行商关联
  - `series`：字符串，最长 512 字符；空字符串表示清除
  - `original_work_url`：原作漫画链接，最长 1024 字符，须为 `http` 或 `https`。仅当该资源类别包含「原作」，或以「原作」开头（如「原作コラボ」）时可以设置；传空字符串可清除。若本次把类别改成不再包含原作，已保存的链接会一并清除
  - `playback_position_seconds`：非负整数，上次播放进度（秒）
  - `increment_watch_count`：`boolean`，为 `true` 时在保存进度的同时累计一次观看次数
  - `reset_playback_position`：`boolean`，为 `true` 时清除已存进度

返回：`avid`, `watched`, `is_favorite`, `rating`, `user_note`, `region`, `translated_title`, `translation_status`, `playback_position_seconds`, `watch_count`, `last_watched_at`（Unix 秒，可为 null）。若本次更新了制作资讯，还会返回 `director`, `studio`, `label`, `series`, `actors`, `genres`, `original_work_url`。已手动修改的制作资讯会保留，后续重新整理不会覆盖这些字段。`original_work_url` 只在类别仍包含原作时返回，否则为空字符串。

资源 metadata（`GET /resource/metadata`）与列表摘要亦包含上述播放历史字段。

---

## 封面与缩略图

- 方法：GET
- 路径：`/nassav/api/resource/cover?avid=<AVID>[&size=small|medium|large][&v=hash]`

行为：

- 无 `size` 时返回原始封面文件（若存在）；有 `size` 时返回对应尺寸的缩略图，路径为 `resource/cover/thumbnails/{size}/{AVID}.jpg`。
- 若缩略图不存在，后端会按需生成并返回（best-effort）。
- 响应包含 `Cache-Control: public, max-age=31536000` 及 `ETag` 与 `Last-Modified`，支持条件请求头返回 `304`。

示例：

```json
<img src="/nassav/api/resource/cover?avid=ABC-123&size=small" />
```

条件请求示例：

```json
If-None-Match: "etag-value"
If-Modified-Since: Wed, 21 Oct 2015 07:28:00 GMT
```

若匹配，后端返回 `304 Not Modified`（无 body），浏览器/客户端使用缓存数据。

---

## 获取视频文件路径

- 方法：GET
- 路径：`/nassav/api/downloads/abspath?avid=<AVID>`
- 功能：返回视频文件的绝对路径。Compose 部署中通过 `VIDEO_HOST_DIR` 映射到宿主机目录，然后拼接 `config.FilePathPrefix`；浏览器需能访问此路径。
- 返回示例：

```json
{
  "code": 200,
  "message": "success",
  "data": {
    "abspath": "http://your-server/path/to/video/ABC-123.mp4"
  }
}
```

---

## 串流播放视频

- 方法：GET
- 路径：`/nassav/api/downloads/{avid}/stream`
- 功能：以内联方式返回已下载的 MP4 文件，支持 HTTP `Range` 请求，供浏览器播放器播放与拖曳进度。
- 查詢參數 `lookahead`：正整數秒數，最大 60。只給直向劇院使用。帶上之後，開放式 Range 不會一路串到檔案結尾，而是只回到「目前播放位置之後這段時間」對應的位元組。實際緩衝按平均位元率的 1.5 倍估算，並額外放行約 1 MiB，避免碼率起伏或檔頭讓播放卡住。可再帶 `cue`（秒）把這條連線的起點放在精華片段，不和同一部影片的其他片段互相搶緩衝。沒有 `lookahead` 時，回應與原來相同。
- 播放位置由 `POST /nassav/api/downloads/{avid}/lookahead` 更新。緊接在已放行區間後面的 Range 不會先把整段長度承諾死，回應不帶 `Content-Length`，視窗在約 2.5 秒內沒蓋到就結束，避免滑走後連線一直占著。明顯跳開的 Range 視為快轉或拖曳，改從新起點再放行同樣長度。檔尾的短 Range（約 2 MiB 內）視為 moov 探測，照實回傳且不移動視窗。劇院關閉時不掛播放器。打開後採固定的播放器池：目前這支在播，往下數支與上一支各用一個固定播放器先對好精華起點並暫停，所以正常速度（含往回滑）換片都能接著播；只有連續快滑、超過預備深度時才會短頓。同時預載的數量有上限，避免一次塞爆連線。這些播放器換片時不會被拆掉；被淘汰（離目前太遠）或關閉時才會清掉位址並送出 `release`，連線才不會越積越多。因為會同時預備多路串流，瀏覽器可見的邊緣需啟用 HTTP/2 以免撞到 HTTP/1.1 每來源約 6 條連線的上限。另外，下載完成時會把 MP4 轉成 faststart（moov 置於檔頭），讓首幀與精華起點對位更快。
- 資源沒有有效 `duration`（秒）時，即使帶了 `lookahead` 也退回完整串流。
- 成功回應：完整請求回傳 `200 OK`；範圍請求或被視窗截斷的請求回傳 `206 Partial Content`。
- 檔案不存在時回傳 `404`；請求範圍無效時回傳 `416 Range Not Satisfiable`。

## 回報直向劇院播放位置

- 方法：POST
- 路径：`/nassav/api/downloads/{avid}/lookahead`
- 功能：更新這個登入會話裡、這部已下載影片的 lookahead 視窗。直向劇院大約每秒回報一次，快轉與拖曳時會立刻回報目標時間。暫停後不再推進，串流就停在位置之後這段視窗。
- 請求體：`{ "position_seconds": 12.4, "cue_seconds": 40, "lookahead_seconds": 60 }`。`lookahead_seconds` 可省略，省略時視窗為 20 秒；有帶時規則與串流的 `lookahead` 相同，最大 60 秒。`cue_seconds` 用來對上該精華片段的連線。`{ "release": true, "cue_seconds": 40 }` 會立刻結束這個片段還掛著的串流，滑走時用，避免連線一直占到逾時。
- 成功時 `data.enabled` 為 `true`，並帶 `window_start`、`window_end`（含端點的位元組區間）。沒有有效時長時 `enabled` 為 `false`。
- `position_seconds` 無效時回傳 `400`；影片檔案不存在時回傳 `404`。

---

## 任务队列状态

- 方法：GET
- 路径：`/nassav/api/tasks/queue/status`
- 功能：获取当前任务队列状态（包括所有 PENDING 和 STARTED 状态的任务）
- 返回示例：

```json
{
  "code": 200,
  "message": "success",
  "data": {
    "pending": [
      {
        "task_id": "abc123...",
        "avid": "ABC-123",
        "task_type": "download",
        "status": "PENDING"
      }
    ],
    "active": [
      {
        "task_id": "def456...",
        "avid": "DEF-456",
        "task_type": "download",
        "status": "STARTED",
        "progress": 45.2
      }
    ],
    "total_pending": 10,
    "total_active": 2
  }
}
```

---

## 单项操作返回最新对象

- 新增资源：`POST /nassav/api/resource`（body: {avid, source?}）
  - 返回 `data.resource`：精简资源对象，仅包含以下字段：
    - `avid`: 视频编号
    - `original_title`: 原始标题（来自 Scraper，如 JavBus）
    - `source_title`: 源标题（来自下载源网站，如 Jable/MissAV）
    - `translated_title`: 翻译后的标题
    - `source`: 来源网站名称
  - 返回示例：

    ```json
    {
      "code": 201,
      "message": "success",
      "data": {
        "resource": {
          "avid": "ABC-123",
          "original_title": "テストタイトル",
          "source_title": "ABC-123 Test Title",
          "translated_title": "测试标题",
          "source": "Jable"
        },
        "cover_downloaded": true,
        "metadata_saved": true,
        "scraped": true
      }
    }
    ```

  - 资源已存在时（409）也返回相同格式的精简资源对象

- 刷新资源：`POST /nassav/api/resource/refresh/{avid}`
  - 返回 `data.resource`：刷新后的资源对象
  - **支持细粒度刷新参数**（Body JSON，可选）：
    - `refresh_m3u8`: 是否刷新 m3u8 链接（默认 `true`）
    - `refresh_metadata`: 是否刷新元数据（从 source 重新抓取，默认 `true`）
    - `retranslate`: 是否重新翻译标题（默认 `false`）
  - 示例：

    ```json
    // 只刷新 m3u8 链接
    POST /nassav/api/resource/refresh/ABC-123
    {"refresh_m3u8": true, "refresh_metadata": false, "retranslate": false}

    // 只重新翻译
    POST /nassav/api/resource/refresh/ABC-123
    {"refresh_m3u8": false, "refresh_metadata": false, "retranslate": true}

    // 刷新元数据并重新翻译（注意：会先刷新元数据获取新标题，再执行翻译）
    POST /nassav/api/resource/refresh/ABC-123
    {"refresh_metadata": true, "retranslate": true}
    ```

  - 响应包含：
    - `resource`: 更新后的资源对象
    - `metadata_refreshed`: 是否刷新了元数据
    - `m3u8_refreshed`: 是否刷新了 m3u8
    - `translation_queued`: 是否已提交翻译任务（异步）
    - `cover_downloaded`, `metadata_saved`, `scraped`: 保存结果

- 删除资源：`DELETE /nassav/api/resource/{avid}`
  - 返回 `data.resource`（删除前序列化对象）和 `deleted_files`

- 下载视频：`POST /nassav/api/downloads/{avid}`
  - 功能：提交视频下载任务（异步，使用 Celery）
  - 前提：资源元数据必须已存在
  - 返回示例：

    ```json
    {
      "code": 202,
      "message": "下载任务已提交",
      "data": {
        "avid": "ABC-123",
        "task_id": "celery-task-id",
        "status": "pending"
      }
    }
    ```

  - 如果视频已下载，返回 `code: 409, message: "视频已下载"`
  - 如果任务已存在，返回 `code: 409, message: "下载任务已存在"`

- 删除视频：`DELETE /nassav/api/downloads/{avid}`
  - 功能：删除已下载的视频文件
  - 删除前会中止同一 API 程序当前持有的该影片串流，避免 Windows 因播放中的檔案控制代碼而拒絕删除；檔案暫時忙碌時會短暫重試。
  - 返回示例：

    ```json
    {
      "code": 200,
      "message": "success",
      "data": {
        "avid": "ABC-123",
        "deleted_file": "ABC-123.mp4",
        "file_size": 1234567890
      }
    }
    ```

前端应在收到 `resource` 对象后做局部合并更新，而非整页刷新。

---

## 批量接口

1. 批量资源操作

- 方法：POST
- 路径：`/nassav/api/resources/batch`
- Body 示例：

```json
{
  "actions": [
    { "action": "add", "avid": "ABC-123", "source": "any" },
    { "action": "refresh", "avid": "DEF-222" },
    { "action": "delete-video", "avid": "XYZ-001" },
    { "action": "delete-all", "avid": "OLD-999" }
  ]
}
```

- 返回：`data.results` 为数组，每项包含 `action, avid, code, message, resource?, deleted_files?, deleted_file?, file_size?`。

**操作说明**：

- `add`：添加资源
  - 如果资源已存在，返回 `code: 200, message: "already exists"` 和现有资源数据
  - 如果资源不存在，从指定 source 获取并创建，返回 `code: 201, message: "created"`
  - 如果获取失败，返回 `code: 404, message: "获取信息失败"`
- `refresh`：刷新资源
  - **支持细粒度刷新参数**（可选，默认全部刷新）：
    - `refresh_m3u8`: 是否刷新 m3u8 链接（默认 `true`）
    - `refresh_metadata`: 是否刷新元数据（默认 `true`）
    - `retranslate`: 是否重新翻译（默认 `false`）
  - 示例：

    ```json
    {
      "actions": [
        { "action": "refresh", "avid": "ABC-123", "refresh_m3u8": true, "refresh_metadata": false },
        { "action": "refresh", "avid": "DEF-456", "retranslate": true }
      ]
    }
    ```

  - 返回 `code: 200, message: "refreshed"`，`refresh_info` 包含操作结果，以及更新后的资源数据

- `delete-video`：只删除视频文件（保留元数据）
  - 返回 `code: 200, message: "视频已删除"`，包含 `deleted_file` 和 `file_size`
  - **数据库操作**: 更新记录标记视频不存在（`file_exists=False`）
  - **保留内容**: 元数据记录、封面图片、备份目录
  - 示例返回：

    ```json
    {
      "action": "delete-video",
      "avid": "ABC-123",
      "code": 200,
      "message": "视频已删除",
      "deleted_file": "ABC-123.mp4",
      "file_size": 1234567890
    }
    ```

- `delete-all` 或 `delete`：删除全部数据（视频+元数据+封面+备份）
  - 返回 `code: 200, message: "已删除全部数据"` 和删除前的资源数据
  - **删除内容**: 视频文件、封面图片、备份目录、数据库记录
  - 示例返回：

    ```json
    {
      "action": "delete-all",
      "avid": "ABC-123",
      "code": 200,
      "message": "已删除全部数据",
      "resource": {...},
      "deleted_files": ["ABC-123.jpg", "ABC-123.mp4"]
    }
    ```

1. 批量下载提交

- 方法：POST
- 路径：`/nassav/api/downloads/batch_submit`
- Body：`{ "avids": ["ABC-123","DEF-222"] }`
- 返回：每个 avid 的提交结果（`task_id` 或 409 表示任务已存在）。

前端在处理批量返回时应使用返回的 `resource` 对象做局部合并更新。

---

## 模拟下载（仅 DEBUG 模式）

- 方法：POST
- 路径：`/nassav/api/downloads/mock/{avid}`
- 功能：模拟下载任务，用于测试下载流程（不实际下载视频）
- 仅在 `DEBUG=True` 时可用
- 请求 Body（可选）：

  ```json
  {
    "duration": 30 // 模拟下载持续时间（秒），默认 30，范围 1-300
  }
  ```

- 返回示例：

  ```json
  {
    "code": 202,
    "message": "模拟下载任务已提交",
    "data": {
      "avid": "ABC-123",
      "task_id": "mock-task-id",
      "duration": 30
    }
  }
  ```

---

## 缓存与条件请求（前端要点）

- 对于 metadata/cover/thumbnail，后端会返回 `ETag` 与 `Last-Modified`。
- 浏览器会自动管理条件请求；若使用 `fetch`/`axios` 手动请求，可在请求头中传 `If-None-Match` 或 `If-Modified-Since`，并在收到 `304` 时复用本地缓存。

示例（curl）:

```json
curl -i -H 'If-None-Match: "123abc"' "http://<host>/nassav/api/resource/cover?avid=ABC-123&size=small"
```

---

## 响应 Envelope 约定

- `code`：业务层码，`200`/`0` 表示成功（视端点而定），非 2xx 需参考 `message` 字段并处理错误。
- `message`：可展示的错误/成功信息
- `data`：主载荷（资源数组、单个 resource、results 等）
- `pagination`（可选）：当返回分页集合时包含 `total,page,page_size,pages`。

---

## 示例前端注意事项（简短）

- `fetchResources` 应将 `search,status,sort_by,order,page,page_size,source,actor,genre,publisher,min_rating,watched,is_favorite,has_rating` 传给后端，直接使用后端返回 `data` 与 `pagination` 渲染。
- 资源库页应将 `search`、`status`（筛选）、`sortBy`、`order`、`page`、`pageSize` 及可选 `actor`/`genre`/`publisher`/`minRating` 写入 URL query，便于分享与浏览器返回。
- 搜索框添加 200–400ms 防抖，减少请求频率；支持进阶语法见上文 `search` 参数说明。
- 在新增/刷新/批量接口返回 `resource` 时做局部合并更新。
- 图片直接使用 `thumbnail_url` 作为 `img.src`，依赖浏览器自动带条件头，或手动在 axios 中传 `If-None-Match`。

---

## 异步资源抓取任务（P1）

旧 `POST /nassav/api/resource`、`POST /nassav/api/resource/refresh/{avid}`、`POST /nassav/api/resources/batch` 保持同步响应结构。新接口不会在 HTTP 请求中等待 Byparr。

- `POST /nassav/api/resource/jobs`：提交一条 `add` 或 `refresh` 任务。请求示例：`{"action":"add","avid":"ABC-123","source":"any","region":"日本"}`。`region` 可选，仅 `add` 生效，最长 64 字符；省略或空字符串表示不填写。抓取完成后只在资源地区仍为空时写入，不会覆盖用户之后改过的地区；刷新请求里的 `region` 会被忽略。刷新可传 `refresh_m3u8`、`refresh_metadata`、`retranslate` 布尔值；重新翻译在刷新后提交。提交成功或重复提交均返回 HTTP 202，`data` 含 `task_id`、`status_url`、`status_token`、`job` 和 `duplicate`。添加已存在资源为 409；刷新不存在资源为 404；参数错误为 400；队列不可用为 503。
- `POST /nassav/api/resource/jobs/batch`：请求 `{"actions":[{"action":"add","avid":"ABC-123","region":"日本"},...]}`，一次 1–100 项，仅接受添加/刷新。每项可带自己的 `region`，规则与单条添加相同。HTTP 202 的 `data.results` 按输入顺序逐项给出 202、400、404、409 或 503；某项失败不阻止其他项入队。每个成功项有独立的 `task_id`、`status_url`、`status_token` 和 `duplicate`。
- `GET /nassav/api/resource/jobs/{task_id}`：请求头 `X-Resource-Job-Token: <status_token>` 必填。返回最新快照；令牌无效为 403，未知或过期任务为 404，Redis 不可用为 503。令牌有效期覆盖最长排队、运行和终态快照保留时间，不要写入公开日志或分享链接。
- `DELETE /nassav/api/resource/jobs/{task_id}`：请求头 `X-Resource-Job-Token: <status_token>` 必填。取消排队中或运行中的任务，快照变为 `failed` 且 `error_code=CANCELLED`，并释放该编号的任务锁以便重新提交；已是终态则幂等返回当前快照。令牌无效为 403，未知或过期任务为 404，Redis 不可用为 503。

快照字段为 `task_id`、`job_type=scrape`、`action`、`avid`、`state`、`stage`、`version`、`updated_at`、`resource_avid`、`error_code`、`message`。状态顺序为 `queued → running → succeeded|failed`；运行阶段按实际执行进入 `source_lookup`、`metadata`、`cover`、`saving`、`translation_queued`。无总工作量时不提供百分比。前端应在入队后先查快照，按 `version` 忽略旧事件；成功后再重新查询资源。`scrape_job_update` WebSocket 事件仅含任务 ID、类型、状态、阶段、版本和更新时间；完整快照需凭令牌查询。

资源编号采用大小写归一化后的单一任务锁，因此同一编号的添加与刷新互斥；重复提交返回正在处理的任务。排队任务 4 小时未开始则过期，锁最长保留 4 小时并在运行阶段续期；终态保存 24 小时；worker 丢失后待锁过期，查询会返回 `WORKER_LOST` 并允许重新提交。当前业务接口和任务 WebSocket 均要求 operator session；任务快照还要求独立签名令牌。远程部署必须使用同源 HTTPS 代理。

## 跨装置播放进度同步（PATCH /api/resource/{avid}/status）

- 新增可选参数 `client_updated_at`（unix 毫秒）：进度采样时间。服务端会将其截断到不晚于服务器当前时间后存入 `last_watched_at`。
- 若 `client_updated_at` 早于已存储的 `last_watched_at`，本次 `playback_position_seconds` 不会写入（避免旧装置覆盖新进度），其余字段（如 `increment_watch_count`）照常处理。
- 响应 `data` 新增 `stale`（boolean）：`true` 表示本次进度被视为过期而忽略，`playback_position_seconds` 为服务端最新值。
- 未传 `client_updated_at` 时行为与旧版一致。

## X 影片庫

與 AV 資源隔離。影片檔在 `XVIDEO_DIR`，縮圖與推文 HTML 在 `XVIDEO_META_DIR`（預設 `resource/xvideo_cover/`）。這兩個位置對應 NASSAV : X 下載器的本機下載資料夾與影片縮圖儲存資料夾。服務啟動後會監看資料夾並自動掃描。回應沿用本文件的 envelope。

- `POST /nassav/api/xvideos/scan`：掃描目錄。`data` 含 `created`、`updated`、`missing`、`skipped`、`directory`、`meta_directory`。創作者、內文與封面來自推文 HTML 與同資料夾縮圖。
- `GET /nassav/api/xvideos`：分頁列表。Query：`q`、`creator`（ID 或名稱）、`tag`（ID 或名稱）、`favorite=1`、`page`、`page_size`。`pagination.directory` 為掃描目錄。
- `GET /nassav/api/xvideos/{id}`：詳情，額外含 `user_note` 與自訂標記。
- `PATCH /nassav/api/xvideos/{id}`：可更新 `title`（內文，可空白，最長 8000 字）、`creators`（名稱陣列）、`tags`（名稱陣列）、`is_favorite`、`watched`、`rating`（0–4）、`user_note`。名稱不存在時建立創作者或標籤。掃描不會把檔名寫進 `title`。
- `DELETE /nassav/api/xvideos/{id}`：刪除資料庫紀錄與上傳封面，不刪影片檔。
- `GET/POST/DELETE /nassav/api/xvideos/{id}/cover`：讀取、上傳或清除封面。上傳欄位名 `file`。
- `GET /nassav/api/xvideos/{id}/stream`：支援 `Range: bytes=`，不使用 AV lookahead。以非同步 256 KiB 區塊傳送，避免 ASGI 將大型回應整部緩衝；取消或滑走時釋放檔案。
- `POST /nassav/api/xvideos/{id}/progress`：`playback_position_seconds`、`increment_watch_count`、`reset_playback_position`、`client_updated_at`。過期樣本回 `stale: true` 且不覆蓋較新進度。
- `GET /nassav/api/xvideos/creators` 與 `GET /nassav/api/xvideos/creators/{id}`：創作者與作品數。`GET/POST/DELETE .../avatar` 管理頭像。
- `GET /nassav/api/xvideos/tags` 與 `GET /nassav/api/xvideos/tags/{id}`：標籤與作品數。各自的影片列表使用上方列表的 `creator` 或 `tag` 參數。

## 資源庫本機串流

`GET /nassav/api/resources` 的資源摘要包含 `duration`（秒，未知為 null），
讓隨機播放在影片載入前即可計算精華起點，避免先讀片頭再重新定位。

儲存統計 `GET /nassav/api/storage/stats` 的 overview 提供
`xvideo_total_bytes`、`xvideo_total_gb`、`xvideo_file_count`。
`other_total_bytes/gb` 僅計算封面等其他資源，不包含一般影片與 X 影片容量。

`GET /nassav/api/downloads/{avid}/stream` 讀取影片目錄中的 `{AVID}.mp4`，
支援 HTTP Range（206）、無效範圍（416）及缺檔（404）。
`GET` 帶 `lookahead` 時使用播放視窗限制傳輸量，保留檔頭／檔尾索引探測；
未帶參數維持標準 Range 串流，未知時長也回退標準串流。
`POST /nassav/api/downloads/{avid}/lookahead` 以 `position_seconds` 推進視窗，
可指定 `lookahead_seconds`（上限 60 秒）及 `cue_seconds` 區分同部影片的片段。
`release: true` 或 `DELETE` 釋放指定片段的等待串流；進度更新不會清除下一支預載。

下載任務成功後會先執行 faststart 無重編碼索引重排，再通知完成與記錄最終檔案大小。
既有檔案可使用 `scripts/ensure_faststart.py --apply` 補齊。

### X 影片全部刪除

`DELETE /api/xvideos/{id}` 現在刪除實體影片檔、上傳／擷取封面及資料庫紀錄。
先驗證影片與封面路徑均位於配置目錄內，影片缺檔仍可清除紀錄。
檔案刪除失敗回傳 409 並保留紀錄；前端須顯示不可復原的確認訊息。
共享來源縮圖、推文側車及創作者資料不做批量刪除。

### 獨立照片庫

沿用操作員登入與 CSRF 保護，回應使用既有 `{code,message,data,pagination}` envelope。

| 方法   | 路徑（相對 `/nassav/api`）          | 行為                                                                                                                                                        |
| ------ | ----------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| GET    | `/photos`                           | `page`、`page_size`（最多 100）、`search`、`tag`、`album`、`favorite=true`、`recent=true`、`sort=newest/oldest/title/random`；data 包含 items、tags、albums |
| POST   | `/photos`                           | multipart 欄位 `file`，驗證圖片、建立副本及縮圖；SHA-256 重複回傳既有照片                                                                                   |
| PATCH  | `/photos/{uuid}`                    | 更新 title、tags、albums、is_favorite；標籤及相簿最多各 30 個、各 50 字                                                                                     |
| DELETE | `/photos/{uuid}`                    | 刪除庫內副本與縮圖、保留下載來源原檔                                                                                                                        |
| POST   | `/photos/{uuid}/viewed`             | 記錄最近瀏覽時間並遞增次數                                                                                                                                  |
| GET    | `/photos/{uuid}/image`              | 登入後存取原始圖片，private/no-store                                                                                                                        |
| GET    | `/photos/{uuid}/thumbnail?size=640` | WebP 縮圖，size 僅接受 320、640、1280                                                                                                                       |
| POST   | `/photos/scan`                      | 掃描設定來源；每輪最多處理 100 個新／變更檔案，回傳 imported、duplicates、failed、more、directories                                                         |

隨機排序可附加 `seed`；同一 seed 的分頁順序固定，避免跨頁重複。
照片不加入影片 API 或播放佇列。細節與限制見 [照片庫](../../docs/photo-library.md)。

## 字幕 API

`GET /nassav/api/subtitles/{target}/entities` 讀取影片人物詞庫與目前出現位置；
`PUT` 傳入 `{revision,characters,excluded?}` 取代人物資料（最多 100 人），revision 不符回傳 400，
字幕工作執行中回傳 409。人物含 id、name_ja/name_zh/name_en、aliases、confirmed、color（0–5）。
沿用登入與 CSRF。POST 字幕 operation=entities 執行獨立人名候選工作，不修改 SRT 或啟動 ASR。

`excluded` 為此影片獨立的排除清單（最多 1000 筆，整份詞庫上限 2 MiB），與 characters 分開。
每筆含 id、name_ja/name_zh/name_en、aliases；後端填入 UTC excluded_at 與 source=user-deletion。
刪除只需從 characters 移除，刪除並排除另加入 excluded；解除排除則移除對應 excluded 項目。
兩份清單共用 revision 並原子保存，其他人物的 ID 及色盤保持原值。舊客戶端省略 excluded 時保留既有排除紀錄，
明確傳入空陣列才清空；磁碟寫入失敗回傳 503，原詞庫不變。
再次人名辨識只排除 Unicode NFKC、去首尾空白及大小寫正規化後完全相同的已知名稱／別名，不做模糊或子字串比對。

POST 字幕工作另接受 `translation`（`local`／`hy-mt3`，預設 local）與 `context`
（布林，預設 true）。GET 工作回傳相同設定，並提供 `hy_mt3_ready` 表示
本機指定模型是否已安裝；選擇器保留舊客戶端相容性。

所有端點沿用登入與 CSRF 保護，`target` 為番號或 `x:<id>`。

| 方法   | 路徑                                            | 行為                                                                                                |
| ------ | ----------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| GET    | `/nassav/api/subtitles/{target}`                | 回傳 target、tracks、job、engine_ready                                                              |
| POST   | `/nassav/api/subtitles/{target}`                | `{mode: ja/en/zh/all, quality: auto/fast/balanced/quality}` 建立或沿用目前工作，202；引擎未設定 503 |
| DELETE | `/nassav/api/subtitles/{target}`                | 取消排隊／執行中的工作，不刪除字幕                                                                  |
| PUT    | `/nassav/api/subtitles/{target}`                | `{language: ja/en/zh-TW/und, srt: UTF-8文字}` 匯入，201；已有字幕或工作執行中 409                   |
| GET    | `/nassav/api/subtitles/{target}/{language}.vtt` | 原生 WebVTT 軌道，私人 no-store；無效／不存在 404                                                   |

job 包含 attempt、state、mode、quality、stage、progress、error、no_speech。
tracks 包含 language、label、version。詳見 [字幕設計](subtitles.md)。

字幕 PUT 亦接受 multipart 的 `language` 與 `file`（UTF-8 SRT，上限 32 MB）；
播放器使用此格式上傳。JSON 匯入仍受部署的 JSON 請求大小限制。

影片刪除端點與批次刪除統一呼叫 `unlink_video_file`，先暫停新串流並關閉
NASSAV 此後端程序持有的串流，再重試刪檔。一般影片及 X 播放共用登記機制，
刪檔後串流讀取會正常結束。全部刪除須先完成影片刪檔，失敗不清除紀錄。
其他程式持有且不允許刪除的 Windows 控制代碼仍可能阻止刪檔；不強制終止外部程式。

## 各類儲存目錄

`GET /api/storage/paths` 的 `directories` 列出目前位置、待重啟位置與名稱。
`PUT /api/storage/paths` 可傳 `{"directories":{"photo_dir":"E:/NASSAV/photos"}}`。
其他支援項目由 `storage_locations.LOCATIONS` 列舉，僅接受白名單中的絕對目錄。
保存至後端 `config/storage-locations.json`，完整重啟 API、worker 後套用。
不自動搬移既有檔案；錯誤路徑整批拒絕。SQLite 僅允許已備妥同名資料庫檔的新目錄，
啟動時再次檢查存在，避免建立空白資料庫。PostgreSQL 不提供本機目錄設定。

## 進階字幕模型 API

字幕清單 GET 可附加 playback_only=1，供劇院讀取既有字幕；不探測引擎或查詢
Ollama，job 為 null，就緒旗標為 false。管理介面仍使用原有完整查詢。

`GET /nassav/api/subtitle-models` 回傳白名單模型安裝狀態、工作、版本、磁碟與
Ollama 配置；`POST` 傳入 `model` 欄位排隊準備；`DELETE` 傳入同一欄位取消。
沿用既有登入與 CSRF 保護。模型 key：auto、fast、balanced、quality、extreme、
hy-mt3、hy-mt3-7b。字幕工作新增 refine、rerecognize 布林選項，品質支援 extreme，
翻譯引擎支援 hy-mt3-7b；回傳 quality_report 含 repaired、examined、skipped_manual。

POST 另接受 operation：generate（預設）、resegment、realign、retranslate、regenerate。
另支援 punctuate、reflow：僅處理所選程式字幕文字，不改時間戳、不依賴時間快取，
不啟動 ASR 或翻譯。segmentation 新增 target_chars（8–32，預設 16）、max_chars
（16–120，預設 32），前者不可大於後者。新預設 max_seconds=4.5、pause_ms=300。
0042 另支援 optimize、restore 與 `languages: ["ja", "en", "zh-TW"]` 的非空子集。
後製需要指定既有程式字幕；手動修改受保護。resegment 現在只用快取，不回退至 ASR。
realign／optimize 在目前引擎明確回報缺少獨立對齊 provider，不會啟動 ASR 或翻譯。
restore 還原上次後製全部語言，拒絕覆蓋後續修改；缺少映射／快取時回傳可讀錯誤。
完整 GET 新增 management（cache_ready、realign_ready、restore_languages 及原因），
tracks 新增 source、protected、modified、file_status。playback_only 保持精簡查詢。
另支援 segment_only：只以有效快取套用來源日文斷句設定，強制 mode=ja，略過辨識、
局部重辨識、翻譯與校正；缺少快取時失敗，不自動啟動模型。既有翻譯檔保留原樣。
retranslate 不可搭配 mode=ja；所有操作保留手動字幕。segmentation 預設為
`{enabled:true,line_chars:18,max_lines:2,max_seconds:5,min_seconds:0.8,chars_per_second:9,pause_ms:400}`。
line_chars 範圍 8–60、max_lines 1–3、max_seconds 1–20、min_seconds 0.1–3、
chars_per_second 3–30、pause_ms 100–2000；前兩者及 pause_ms 必須是整數，
min_seconds 不可大於 max_seconds。未知鍵／錯誤型別回傳 400。
工作回傳 operation、segmentation；quality_report 新增 timing 與 tracks。
timing.warnings 包含 long、short、fast、wide 數量；unaligned_segments 為保留原區間段數。
timing.alignment_summary 新增 source_segments、token_segments、segment_only_segments
及 fallback_reasons（text_changed、missing_or_invalid_tokens、no_matching_evidence、
ambiguous_evidence）。舊 unaligned_segments 為相容保留，不能解讀為原始 token 全部缺失。
duration_checked 表示有完整音訊時長，alignment 揭露原生時間估計來源，不代表人工驗證。
新增 stage：timing_cache、alignment、segmentation、timing_validation，仍回報階段進度。

CUDA ASR 另回報 `waiting_gpu`（progress=null）。`quality_report.asr` 含 requested
（auto/cuda/cpu）、fallback_reason 與 events。device 為實際 cpu/cuda，phase=checkpoint
表示重用已驗證辨識，不代表本次啟動 GPU；wait_seconds 為資源等待牆鐘時間。
運算裝置由部署的 Subtitles.ASRBackend 決定，不新增客戶端可執行檔路徑參數。

Phase 4A 的同一 events 陣列另含 `model_runtime`（owned、startup_seconds、model）與
`model_release`（owned、unload_confirmed、process_released、release_seconds）。
owned=false 表示共享模型未受生命週期管理；不代表模型啟動失敗。無新增 API 或請求參數。

Phase 4B 的 `quality_report.timing.alignment_summary.states` 提供逐片段證據分類的數量，
Token 仍為原生模型估計。Phase 4C 的 `quality_report.asr.events` 另含 `checkpoint_plan`
（windows、hits、pending）與 `checkpoint_save`（window、device、incremental）。
incremental 表示程序執行中保存已關閉且通過驗證的視窗，不表示接受未完成的 JSON。

Phase 5 沿用 quality_report JSON，增加可選 translation_cache：final_hits／final_misses、
draft_hits／draft_requests、refine_hits／refine_requests、refine_rejected、invalid_cache_rows、
http_requests／http_completed。階段 requests 計算完整有效回應；HTTP requests 是送出嘗試，
completed 為完整有效字幕回覆。完整快取命中不增加 HTTP 數量；舊工作可沒有此欄。
另有 journal_mode（wal／delete 等，未使用時為 null），不表示同步寫入被降低。
沒有新增 API、客戶端可執行路徑或字幕品質預設。

Phase 5.8 的字幕工作可含 quality_report.asr.performance，以 version=1 提供階段 calls、
inclusive_seconds／exclusive_seconds、heartbeat／writer-handle 計數、原生 wall_seconds 與
internal_ms，以及 runner-local 資產雜湊統計；舊工作可缺少此欄。失敗工作也可保留 asr。
新增 asr_assets／asr_vad／asr_loading／asr_validation 進度，仍屬辨識步驟；等待與驗證使用
不定進度，辨識百分比只代表實際已驗證視窗。模型與品質參數未變更。

字幕 POST operation=repair_versions：無模型推論，備份並修復紀錄。operation=restore_revision 搭配 language、revision、expected_revision 復原備份，拒絕並行工作或舊版請求。GET management.versions 提供按語言分組的歷史紀錄。

照片 DELETE /api/photos/{id}?delete_source=true 可完全刪除照片庫檔案、縮圖與已記錄且內容雜湊相同的來源原檔。來源限設定的照片來源目錄，拒絕已變更或越界的主來源；預設 DELETE 仍只刪副本。

字幕 POST operation=delete_revision：搭配 language、revision、expected_revision，僅可刪除非目前版本；拒絕執行中任務、待恢復提交與過期版本請求。內容備份只在沒有其他語言或版本引用時刪除，版本號不重用。

照片縮圖簡化：大圖只儲存一張 640×1280 邊界內的 WebP 列表縮圖；原圖不超過該尺寸時直接讀取原圖。既有 size=320/640/1280 網址均相容，回應 Content-Type 依實際檔案格式。

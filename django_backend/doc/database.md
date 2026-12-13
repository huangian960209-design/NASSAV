# 資料庫與備份說明

SQLite 是本地和默认 Compose 数据库，由 `Database.Path` 或 `DATABASE_PATH` 指定，Compose 中的文件及 WAL/SHM 位于 `deploy-data/db/`。本地开发可在忽略的 `config/config.yaml` 中将 `Database.Engine` 设为 `postgres`，并配置 `Host`、`Port`、`Name`、`User`、`Schema` 及 `Password` 或 `PasswordFile`；环境变量可覆盖对应值。`Schema` 默认 `public`，需预先存在且应用账号需有权限；应用不会自动创建 schema。例如：

```yaml
Database:
  Engine: postgres
  Host: 127.0.0.1
  Port: 5432
  Schema: nassav_dev
  Name: nassav_dev
  User: nassav_dev
  Password: your-local-development-password
```

模板中的密码为空。缺少凭证或 engine 值错误时 Django 启动失败，不回退到 SQLite。Compose 基础文件显式选择 SQLite；添加 `compose.postgres.yaml` 后统一选择 PostgreSQL，并挂载密码 secret。仅修改 `.env` 中的 `DB_ENGINE` 会被模式检查拒绝。所有后端服务共享相同配置目录和数据库模式。数据库连接切换不修改模型；schema 由 `search_path` 选定。部署说明见[这里](compose-deployment.md)。

数据库字段、密码文件及环境变量的优先级见[启动配置契约](configuration-contract.md)。密码文件必须是容器可读取的普通文件。

`backup_database` 按当前引擎选择 SQLite 文件快照或 PostgreSQL custom-format `database.dump`。PostgreSQL 文件位于 `backup/database_postgresql_{timestamp}/`，带引擎和服务端主版本元数据。PostgreSQL 恢复命令 `restore_postgres_backup` 只接受空数据库；先创建新的空库，再在配置指向该库时执行恢复。备份目录会由 `sync_backups` 一并同步。使用 PostgreSQL 时自动清理只处理 PostgreSQL 备份，保留 SQLite 快照供回滚。

## MCP 讀取契約

可選 MCP 服務只讀既有 `AVResource`、演員與分類關聯，沒有新增 migration。
`watch_count` 為累計開始播放次數，`last_watched_at` 是最後觀看時間，
播放位置不等於觀看時長；MCP 不據此生成精確年度時數。
獨立 X 影片庫不在本階段範圍。詳見 [MCP 串接](mcp-connector.md)。

## Database Overview

- **Scope:** 介绍与 `AVResource` 相关的数据库表、它们之间的关系、字段语义、索引、以及元数据/封面/视频的持久化和更新流程。

## Models & Tables

- **`SourceCookie` (`source_cookie`)**: 存储下载源的 Cookie 配置表。
  - 关键字段：
    - `source_name` (Char, unique, primary_key): 源名称，主键。
    - `cookie` (Text): Cookie 字符串。
    - `updated_at` (DateTime, auto_now): 更新时间，自动更新。

- **`OperatorProfile` (`nassav_operator_profile`)**: 存储管理员使用者在登录/切换界面上的视觉配置。
  - 关键字段：
    - `user` (OneToOneField -> `AUTH_USER_MODEL`): 对应的 Django 管理员账号。
    - `avatar_color` (Char, max_length=24, default=`"coral"`): 头像预设颜色标识（`coral`/`blue`/`amber`/`emerald`/`violet`/`rose`/`teal`/`indigo`）。
    - `updated_at` (DateTime, auto_now): 更新时间。

本次 Byparr 页面获取迁移没有数据库 schema 变更。MissAV 浏览器自动 Cookie 经 `SourceCookieRepository` 保存，并通过 `SourceManager` 更新运行时缓存；失败时不覆盖既有 Cookie。浏览器返回的临时 Cookie 不新增持久化字段。

- **`AVResource` (`nassav_avresource`)**: 主表，保存 AV 元数据（除封面与视频文件外的所有字段）。
  - 关键字段：
    - `avid` (Char, unique, db_index): AV 编号，主查找键。
    - `original_title` (Char, db_index): Scraper 获取的原始标题（通常为日语，来自 Javbus）。
    - `source_title` (Char, nullable): Source 获取的标题（备用，来自 MissAV/Jable 等）。
    - `translated_title` (Char, nullable, max length 1024): 翻译后的标题（中文，由 Ollama 翻译）。
    - `translation_status` (Char, db_index): 翻译状态，可选值：pending（待翻译）、translating（翻译中）、completed（已完成）、failed（翻译失败）、skipped（跳过）。
    - `source` (Char, db_index): 抓取来源/Downloader 名称。
    - `region` (Char, db_index, 数据库默认空字符串): 用户手动填写的地区，最长 64 字符；刮削与重新整理不会覆盖。数据库层有默认值，因此尚未包含该字段的旧进程在新增资源时也可以省略它。
    - `release_date` (Char, db_index): 原始发布日期字符串。
    - `duration` (Integer, nullable): 时长（以秒为单位）。注意：爬取数据常为 "150分钟" 字符串，入库时解析为秒；若 mp4 文件存在，则优先使用 `ffprobe` 返回的实际秒数。
    - `metadata` (JSONField, nullable): 原始/完整的爬取 JSON，作为审计与补偿数据源。其中 `user_production` 记录用户在详情页手动改过的演员、类别、导演、制作商、发行商、系列与原作漫画链接 `original_work_url`；重新整理刮削时会保留这些字段，未改过的字段仍随刮削更新。类别包含「原作」（含「原作コラボ」这类以原作开头的名称）时才会显示漫画链接。
    - `m3u8` (Text, nullable): 下载使用的 M3U8 URL（若有）。
    - `cover_filename` (Char, nullable): 相对于 `resource/{avid}/` 的封面文件名（仍把文件保存到磁盘）。
    - `file_exists` (Boolean, db_index): 指示 MP4 是否已下载并存在于磁盘上。
    - `file_size` (BigInteger, nullable): MP4 文件大小（字节）。
    - `watched` (Boolean, db_index): 是否已观看。
    - `is_favorite` (Boolean, db_index): 是否喜爱。
    - `rating` (PositiveSmallInteger, db_index): 用户评价，0 表示未评，1–4 为星级。
    - `user_note` (Text): 用户备注，支持 `[12:34]` 形式的时间戳。
    - `playback_position_seconds` (PositiveInteger): 上次播放进度（秒），播完或接近片尾时归零。
    - `watch_count` (PositiveInteger): 累计开始播放次数。
    - `last_watched_at` (DateTime, nullable, db_index): 最近一次播放时间。
    - `metadata_created_at` (DateTime, nullable): 元数据首次创建时间。
    - `metadata_updated_at` (DateTime, auto_now): 元数据最后更新时间，自动更新。
    - `video_saved_at` (DateTime, nullable): 视频保存时间。
    - `created_at` (DateTime): 记录创建时间。
  - 索引：`avid`, `original_title`, `source`（用于快速检索与分页）。
  - 默认排序：按 `metadata_updated_at` 降序。

- **`Actor` (`nassav_actor`)**: 演员表，去重存储演员名字并建立 M2M。
  - 关键字段：
    - `name` (Char, unique, db_index): 演员名称。
    - `avatar_url` (URLField, nullable): 头像图片URL（来自Javbus，可能为空）。
    - `avatar_filename` (Char, nullable): 头像文件名（存储在 resource/avatar/）。
    - `birthday` (Date, nullable): 生日。年齡與星座不另存，讀取時由生日計算。
    - `height_cm` / `bust_cm` / `waist_cm` / `hip_cm` (PositiveSmallInteger, nullable): 身長與三圍，單位公分。
    - `cup_size` (Char, 可空字串): 罩杯，例如 `E`。
    - `name_zh` / `name_en` (Char, 可空字串): 使用者自填的中文名與英文名，顯示在原名下方，不取代 `name`。
    - `catalog_work_count` / `catalog_photo_count` (PositiveInteger, nullable): 手動登記的收錄作品數與寫真數，與本地 `resource_count` 分開。
    - `updated_at` (DateTime, auto_now): 最后更新时间，自动更新。
  - 默认排序：按 `name` 升序。

- **`ActorSourceMapping` (`nassav_actor_source_mapping`)**: 演员到外部 source 身份的持久化映射表。
  - 关键字段：
    - `actor` (FK): 关联本地 `Actor`。
    - `source_name` (Char, db_index): 外部源标识，当前主要用于 `jable`。
    - `source_actor_name` (Char): source 侧展示名。
    - `source_actor_slug` (Char, nullable): source 侧稳定标识；对 Jable 为 `models/{slug}` 中的 slug。
    - `source_actor_url` (URLField): source 侧演员页 URL。
    - `aliases` (JSONField): source 侧别名列表。
    - `match_method` / `confidence` / `is_verified` / `is_active`: 映射来源与可信度控制字段。
    - `last_seen_at` / `created_at` / `updated_at`: 使用与维护时间。
  - 约束：
    - `(actor, source_name)` 唯一，保证同一演员在同一 source 下只有一条主映射。
    - `(source_name, source_actor_slug)` 唯一，避免两个本地演员绑定到同一个 source slug。

- **`Publisher` (`nassav_publisher`)**: 发行商表（对应刮削 metadata 的 `label`）。
  - 关键字段：
    - `name` (Char, unique, db_index): 发行商名称。
  - 与 `AVResource` 为多对多关系；刮削或迁移时从 `label` 同步。

- **`ResourceCollection` (`nassav_resource_collection`)**: 使用者自订收藏清单（与刮削 `Genre` 无关）。
  - 关键字段：`name`（唯一）、`description`、`sort_order`、`created_at`、`updated_at`。
  - 默认排序：`sort_order` 升序，再按 `name`。

- **`ResourceCollectionItem` (`nassav_resource_collection_item`)**: 清单内资源条目。
  - 关键字段：`collection` (FK)、`resource` (FK，可空)、`x_video` (FK，可空)、`position`（清单内顺序）、`added_at`、`clip_start` / `clip_end`（精華秒數，空值表示整部）、`clip_key`（`起點-終點`，整部為空字串）。
  - 约束：每一筆只能指向資源庫或 X 影片其中一邊。資源庫以 `(collection, resource, clip_key)` 唯一，X 以 `(collection, x_video, clip_key)` 唯一。删除资源、X 影片或清单时级联删除条目。同一作品可以收藏多段精華。

- **`Genre` (`nassav_genre`)**: 类型/标签表。
  - 关键字段：
    - `name` (Char, unique, db_index): 类别名称。
  - 默认排序：按 `name` 升序。

- **`GenreSourceMapping` (`nassav_genre_source_mapping`)**: 本地类别到外部 source 标签/分类身份的持久化映射表。
  - 关键字段：
    - `genre` (FK): 关联本地 `Genre`。
    - `source_name` (Char, db_index): 外部源标识，当前预期主要用于 `jable`。
    - `source_genre_name` (Char): source 侧展示名。
    - `source_genre_slug` (Char, nullable): source 侧稳定标识；对 Jable 为 `tags/{slug}` 或 `categories/{slug}` 中的 slug。
    - `source_genre_url` (URLField): source 侧标签页或分类页 URL。
    - `aliases` (JSONField): source 侧别名或人工补充同义词。
    - `match_method` / `confidence` / `is_verified` / `is_active`: 映射来源与可信度控制字段。
    - `last_seen_at` / `created_at` / `updated_at`: 使用与维护时间。
  - 约束：
    - `(genre, source_name)` 唯一，保证同一本地类别在同一 source 下只有一条主映射。
  - 说明：
    - `source_genre_slug` 不要求唯一；多个本地类别共享同一个 source 标签/分类 slug 是允许的。

- **`RecommendationSnapshot` (`nassav_recommendation_snapshot`)**: 推荐快照表。
  - 关键字段：
    - `recommender_id` (Char, db_index): 推荐器标识。
    - `strategy_id` (Char, db_index): 推荐策略标识。
    - `request_fingerprint` (Char, db_index): 去除随机因素后的请求指纹，用于识别“同一组推荐配置”。
    - `request_payload` (JSONField): 实际执行时的请求参数，包括 limit、seed 参数、历史过滤开关与 `random_seed`。
    - `seed_summary` (JSONField): 本次推荐使用的 seeds 摘要。
    - `item_count` (PositiveInteger): 返回结果数量。
    - `random_seed` (BigInteger): 本次排序使用的随机种子。
    - `generated_at` (DateTime, db_index): 快照生成时间。
  - 用途：
    - 推荐结果审计
    - 为“刷新推荐”提供最近推荐历史
    - 后续策略分析和回放

- **`RecommendationItem` (`nassav_recommendation_item`)**: 推荐结果明细表。
  - 关键字段：
    - `snapshot` (FK): 所属推荐快照。
    - `rank` (PositiveInteger): 在该 snapshot 中的名次。
    - `avid` (Char, db_index): 推荐项对应的资源编号。
    - `title` / `detail_url` / `cover_url` / `source`: 展示与来源字段。
    - `score` (Float): 最终推荐分数。
    - `search_rank` (Integer, nullable): 在外站搜索结果中的位置。
    - `reasons` (JSONField): 对前端展示的推荐理由列表。
    - `matched_seeds` (JSONField): 命中的 seeds 摘要。
    - `score_breakdown` (JSONField): 各 factor 的打分分解。
    - `raw_metrics` (JSONField): views / likes 等原始热度指标。
  - 约束：
    - `(snapshot, rank)` 唯一，保证每个快照中的排序位唯一。

- **`RecommendationItemSeed` (`nassav_recommendation_item_seed`)**: 推荐结果命中的结构化 seed 明细表。
  - 关键字段：
    - `item` (FK): 所属推荐结果明细。
    - `seed_type` (Char, db_index): seed 类型，当前为 `actor` 或 `genre`。
    - `seed_value` / `normalized_value` / `seed_key`: seed 的展示值、归一化值与逻辑键。
    - `source` / `source_name` / `source_identifier`: seed 来源与外部 source 侧身份。
    - `aliases` (JSONField): seed 的别名列表。
    - `weight` / `resource_count` / `preference_score`: 本轮推荐时该 seed 的权重上下文。
  - 约束：
    - `(item, seed_key)` 唯一，保证同一推荐结果里同一 seed 只记录一次。
  - 用途：
    - 替代 `RecommendationItem.matched_seeds` 上的统计职责
    - 支撑近期 seed 暴露统计与后续 seed 级反馈分析

- **`RecommendationAvidBlocklist` (`nassav_recommendation_avid_blocklist`)**: AVID 级永久屏蔽表。
  - 关键字段：
    - `avid` (Char, unique, db_index): 被永久屏蔽的资源编号。
    - `source` (Char, db_index): 屏蔽来源，当前主要为 `manual` 或迁移过来的 `legacy_feedback`。
    - `reason` (Char): 屏蔽原因。
    - `created_at` / `updated_at`: 创建与最近更新时间。
  - 用途：
    - 对用户明确拉黑/屏蔽的具体作品做永久屏蔽
    - 供推荐流程直接构建 `blocked_avids`

- **`RecommendationSeedProfile` (`nassav_recommendation_seed_profile`)**: 推荐因素画像表。
  - 关键字段：
    - `seed_type` (Char, db_index): `actor` 或 `genre`。
    - `value` / `normalized_value`: seed 展示值与归一化值。
    - `source_name` / `source_identifier`: 外部 source 侧稳定身份，可用于表达库外演员/类别。
    - `aliases` (JSONField): 该 seed 的别名。
    - `is_blocked` (Bool, db_index): 是否显式屏蔽该推荐因素。
    - `block_reason` (Char): 屏蔽原因。
    - `recommended_count` / `accepted_count` / `disliked_count`: 推荐次数、采纳次数、不喜欢次数。
    - `last_recommended_at`: 最近一次命中的时间。
  - 约束：
    - `(seed_type, normalized_value, source_name, source_identifier)` 唯一。
  - 用途：
    - 表达演员 / 类别级别的长期偏好画像
    - 支持对库中已有演员 / 类别进行显式屏蔽
    - 为后续 actor / genre 级别的降权与统计提供基础

- **`RecommendationFeedback` (`nassav_recommendation_feedback`)**: 推荐反馈表。
  - 关键字段：
    - `item` (OneToOne FK): 对应的推荐结果明细。
    - `avid` (Char, db_index): 被反馈的资源编号。
    - `feedback` (Char, db_index): 显式反馈类型，当前持久化 `like` 与 `dislike`；接口提交 `clear` 会删除反馈记录。
    - `feedback_value` (SmallInteger): 归一化后的反馈值，`like=1`，`dislike=-1`。
    - `created_at` / `updated_at`: 反馈创建与最后更新时间。
  - 用途：
    - 记录用户对具体推荐结果的显式反馈事件
    - 作为迁移与审计上下文保留
    - 与 `RecommendationAvidBlocklist`、`RecommendationSeedProfile` 联合构成新的长期偏好状态

- **M2M 关系**：`AVResource.actors` 与 `AVResource.genres`（分别通过中间表保存关联）。

## 持久化 & 更新流程（简要）

- 新资源入库（SourceManager.save_all_resources）:
  - 从 scraper 得到 `AVDownloadInfo`（内存结构），包含 `original_title`, `source_title`, `avid`, `m3u8`, `actors`, `actor_avatars`, `genres`, `duration` 等。
  - 封面下载策略：优先从 Javbus 刮削结果中获取封面URL（`cover_url` 字段），使用 `scraper.download_cover()` 下载（带Referer头绕过防护）；如果Javbus没有封面则回退到Source提供的封面URL，使用 `source.download_file()` 下载。封面保存到 `resource/cover/{AVID}.jpg`。
  - 将元数据写入 `AVResource`：
    - `original_title`: Scraper获取的原始标题（通常为日语）。
    - `source_title`: Source获取的标题（备用）。
    - `translated_title`: 初始为空，等待翻译任务填充。
    - `translation_status`: 初始为 "pending"。
    - `metadata`: 保存原始 JSON。
    - `metadata_created_at`: 首次创建时设置为当前时间。
    - `metadata_updated_at`: 自动更新为当前时间。
  - 对 `actors`/`genres` 做 `get_or_create` 并设置 M2M 关系。
  - 若当前 source 为 `Jable` 且拿到了原始作品 HTML，会顺带解析 `div.models a.model`，把本地演员与 `ActorSourceMapping(source_name="jable")` 自动对齐。
  - 演员头像处理：从 `actor_avatars` 字典获取URL，更新 `Actor.avatar_url` 和 `avatar_filename`，使用 `utils.download_avatar()` 下载（带Referer头），保存到 `resource/avatar/` 目录。
  - `duration` 的写入规则：若爬取值是字符串（如 "150分钟"），解析为秒并写入。爬取没有有效片长时，保留数据库里已有的正数片长；已下载且片长仍为空时，用 `ffprobe` 读取 `VIDEO_DIR/{AVID}.mp4` 的秒数补上。下载任务完成时也会用 `ffprobe` 覆盖为文件实际片长。

- 下载任务完成（Celery `download_video_task`）:
  - 任务成功时：检测 `VIDEO_DIR/{AVID}.mp4` 是否存在，若存在则通过 `stat()` 取得 `file_size` 并写入 `AVResource.file_size`，设置 `file_exists=True`，并写入 `video_saved_at` 为当前时间。同时用 `ffprobe` 读取实际片长（秒）写入 `duration`；读不到时保留原有片长。若不存在则将 `file_exists=False`。
  - 重新刮削时，若刮削结果没有有效片长，已有正数 `duration` 会保留；已下载但片长仍为空时，同样用 `ffprobe` 补上。
  - 任务失败或异常时：尽量将 `file_exists=False` 写入数据库并记录失败原因到日志/监控（不抛出未捕获异常以破坏重试机制）。

- 更新资源状态（API PATCH `/resource/{avid}/status`）:
  - 支持更新 `watched`（是否已观看）和 `is_favorite`（是否喜爱）字段。
  - 支持手动更新制作资讯：`actors`、`genres`、`director`、`studio`、`label`（发行商）、`series`、`original_work_url`（原作漫画链接）。名单会替换该资源的关联，并写入 `metadata.user_production`；之后重新整理不会覆盖已手动修改的字段。漫画链接仅在类别包含「原作」时允许写入，去掉这类别后链接会一并清除。
  - 更新时会自动触发 `metadata_updated_at` 字段更新为当前时间（auto_now=True）。
  - 前端通过禁用浏览器缓存的HTTP headers确保获取最新的 `metadata_updated_at` 值。

- 删除资源（API/视图）:
  - 删除磁盘上的封面/MP4 后，会尝试更新 `AVResource`：将 `file_exists=False`、`file_size=None`、`video_saved_at=None`。元数据（JSON）默认保留，除非明确发起数据库删除操作。

- 推荐请求完成（RecommenderManager）:
  - 执行推荐前会根据：
    - `recommender_id`
    - `strategy_id`
    - `request_fingerprint`
      查询最近几次同配置推荐的快照
  - 将这些快照中的 `avid` 作为“最近推荐历史”注入当前请求，优先避免重复返回
  - 若过滤后剩余候选少于本次 `limit`，会回补一部分近期已推荐候选，避免连续刷新时返回数不足
  - 推荐执行完成后：
    - 写入一条 `RecommendationSnapshot`
    - 为每个返回项写入一条 `RecommendationItem`
  - 执行推荐前还会读取 `RecommendationFeedback`：
    - 读取 AVID 黑名单，形成直接过滤集合
    - 聚合历史 seed 画像，形成演员 / 类别 seed 偏好分
    - 将这些学习信号注入 `RecommendationRequest`，供 `FeedbackSignalFactor` 参与打分
  - 对演员 seed，如果名称中包含括号别名，会展开多个搜索关键词参与召回
  - 若演员存在 `ActorSourceMapping(source_name="jable")`，则推荐器会优先使用 `models/{source_actor_slug}` 的 async block 召回该演员作品，再回退到普通搜索
  - 搜索页、演员页、热榜和最近更新页在继续翻页时统一使用 `from=NN`，而不是旧的 `page=N`
  - 还会将 Jable 热榜/最近更新候选作为 discovery 补充写入同一批 `RecommendationItem`
  - 对 discovery 候选，会在配置上限内抓取 Jable 详情页补充 actor/genre 元数据；若详情命中本轮 seed，会写入 `matched_seeds` 和 `RecommendationItemSeed`
  - 若最近推荐过滤后没有剩余候选，会回退到不过滤历史的候选列表，避免返回空结果

- 推荐反馈提交（API `POST /recommendations/feedback`）:
  - 根据 `snapshot_id + avid` 定位唯一的 `RecommendationItem`
  - 对该推荐项执行显式反馈 upsert：
    - `like` 写为 `feedback_value=1`
    - `dislike` 写为 `feedback_value=-1`
    - `clear` 删除当前反馈记录
  - `like` 会累计命中 seed 的 `accepted_count`
  - `dislike` 会累计命中 seed 的 `disliked_count`
  - 如果同一推荐项从旧反馈切换为新反馈或清除反馈，系统会按差异修正 seed 的正负反馈计数
  - AVID 级屏蔽由 `POST /recommendations/avid-blocklist` 独立写入

## 一致性与事务控制

- 对于涉及多表更新（写 `AVResource` + 设置 M2M actor/genre）使用 `transaction.atomic()` 保证原子性。
- 对于下载任务的后置更新（`file_exists`、`file_size`、`video_saved_at`）也使用事务以防止部分写入。

## 查询与搜索

- 常见查询：
  - 按 `avid` 精确查找（主键索引）。
  - 按 `actor`：通过 `Actor` 表反向关联 `resources`（`Actor.resources.all()` 或 `AVResource.objects.filter(actors__name__icontains=...)`）。
  - 按 `genres`：类似 `AVResource.objects.filter(genres__name__in=[...])`。
  - 按标题搜索：支持 `original_title`、`source_title`、`translated_title` 的模糊匹配。
  - 按状态过滤：`watched=True`、`is_favorite=True`、`file_exists=True` 等。
  - 按翻译状态过滤：`translation_status` 字段支持精确匹配。
  - 全文/模糊匹配建议：对标题字段使用数据库的全文/trigram 扩展（在 PostgreSQL 上）以提高搜索体验。

- 聚合查询（Actors/Genres 列表）：
  - 使用 `Actor.objects.annotate(resource_count=Count('resources'))` 获取演员及其作品数统计。
  - 使用 `Genre.objects.annotate(resource_count=Count('resources'))` 获取类别及其作品数统计。
  - 支持按 `resource_count` 或 `name` 排序，可实现"最热演员"或"作品最多类别"等功能。
  - 在过滤 M2M 关系时使用 `distinct()` 避免重复记录（如同时按 actor 和 genre 过滤时）。

## 监控与回滚

- 大规模修复前使用现行一致性管理命令生成报告，并保留日志及数据库备份。
- 在大规模变更前：先执行 `--dry-run`，并备份现有 JSON/资源目录。

## 建议 / 注意事项

- 数据库迁移和恢复依照 [PostgreSQL 迁移计划](postgresql-migration-plan.md)验证；当前业务数据以数据库记录为准，不依赖旧布局的逐资源 JSON 导入命令。
- 若转向生产级数据库（Postgres），为 `actors`/`genres` 添加唯一约束和必要的索引，并考虑使用 `GIN` 索引优化 `metadata` JSON 查询。
- 定期运行对比/校验任务，确保磁盘文件（cover/mp4）与 `AVResource.file_exists`、`file_size` 一致。

文件: `nassav/models.py`, 修复脚本: `scripts/fix_durations.py`。

## X 影片庫

X 影片與 `AVResource` 分開儲存，不使用番號、刮削、發行商、系列或導演。

- **`XVideo` (`nassav_xvideo`)**: 一部已掃描的影片。
  - `relative_path`：相對 `XVIDEO_DIR` 的唯一路徑，使用 `/` 分隔。
  - `title`：推文內文，可超過舊的 512 字。使用者寫過或清空後 `title_customized` 為真，重新掃描不覆蓋。
  - `creators_customized`、`cover_customized`：使用者改過創作者或封面後，掃描不再回填。多於一位創作者時，掃描也不會改成 HTML 裡的單一發文者。
  - `duration`、`file_size`、`file_exists`：掃描時依檔案更新。檔案消失只把 `file_exists` 設為假，不刪紀錄。
  - `cover_filename` 與 `cover_source`：`thumbnail` 指向縮圖資料夾裡、和推文 HTML 放在一起的圖片。`upload` 與舊的 `frame` 指向 `resource/xvideo_cover/`。掃描會把尚未對應的 `frame` 封面改名成和影片相同的主檔名，並改記成 `thumbnail`。
  - 個人欄位與 AV 資源相同語意：`watched`、`is_favorite`、`rating`（0–4）、`user_note`、`playback_position_seconds`、`watch_count`、`last_watched_at`。
- **`XCreator` (`nassav_xcreator`)**: 創作者名稱唯一，可有 `avatar_filename`（存在 `resource/xvideo_avatar/`）。與 `XVideo` 為多對多。
- **`XTag` (`nassav_xtag`)**: 簡單標籤，名稱唯一，與 AV `Genre` 無關。與 `XVideo` 為多對多。

掃描只收 `.mp4`、`.mkv`、`.webm`、`.mov`。空檔與 `.part`、`.tmp`、`.crdownload`、`.download`、`.partial` 會略過。影片在 `XVIDEO_DIR`，對應 NASSAV : X 下載器的本機下載資料夾。縮圖與推文 HTML 在 `XVIDEO_META_DIR`（省略時與 `resource/xvideo_cover/` 相同），對應擴充功能的影片縮圖儲存資料夾。HTML 的「對應影片」對上影片相對路徑，「發文者」與標題是創作者，`<article>` 是內文，同資料夾圖片是封面。還沒有 HTML 的舊紀錄會用目前的內文與創作者補一份，檔名沿用 `{帳號}-{推文 ID}-{序號}`。API 或 `runserver` 執行時會監看這兩個資料夾，檔案穩定後自動掃描。使用者清除封面後不再自動補回，也不刪擴充功能留下的縮圖。刪除影片紀錄不會刪除影片或縮圖，只刪除上傳或舊的擷取封面。

## 觀看洞察資料表

遷移 `0035_video_insights` 新增 `AnalyticsEvent`、`WatchSession`、`VideoDailyStat`、
`PeriodicRecap`、`AchievementRecord`、`AnalyticsSettings`，表名前綴為 `nassav_`。
事件 UUID 主鍵去重，每日統計以 `(day,target)` 唯一，回顧以期間唯一。
`target` 是番號或 `x:{id}`，歷史資料不隨影片刪除。
此遷移不回填觀看時長，也不更動原影片欄位。
原始事件有保留期限，其餘聚合和快照長期保存；詳見 [觀看洞察](video-insights.md)。

X 影片詳情的「全部刪除」會先刪除本機影片檔及專屬上傳封面，再刪除 XVideo 紀錄。
檔案占用時沿用影片刪除重試機制；失敗保留紀錄，不將影片標示為已刪除。

## 照片庫資料表

`0036_photo_library` 新增獨立 `Photo` 與 `PhotoSourceFile`，不修改影片模型。
`Photo` 使用 UUID 主鍵、SHA-256 唯一約束，保存尺寸、格式、原始檔名、檔案大小、
標題、標籤／相簿 JSON 清單、收藏、加入及最近瀏覽時間、瀏覽次數，以及來源擴充欄位。
原檔副本與三種 WebP 縮圖存於 `RESOURCE_DIR/photos`，檔名只使用 UUID 與已驗證格式。
`PhotoSourceFile` 以來源路徑唯一，保存大小／修改時間簽章與匯入狀態；庫內刪除不清除此紀錄，
避免同一來源在下次掃描復活。無效檔案變更簽章後可重試。
備份應同時包含資料庫及 `RESOURCE_DIR/photos`，來源檔案需依使用者原有備份策略保護。
見 [照片庫](../../docs/photo-library.md)。

## 字幕工作（0037）

0038 新增 translation（local／hy-mt3）與 context 布林欄位，保留既有工作的
低資源翻譯預設；翻譯內容快取不存放在主資料庫。

`SubtitleJob` 以 target（番號或 `x:<id>`）為主鍵，保存 attempt UUID、state、mode、
quality、stage、progress、error、no_speech 與 updated_at 心跳。
排隊／執行中的同影片工作去重；重試替換 attempt，過期 worker 無法更新新工作。
字幕及模型 provenance 為側車檔，原影片與既有資料表不變。
狀態與復原規則見 [本機字幕](subtitles.md)。

儲存資料設定提供 SQLite 所在目錄；變更前應透過一致性備份準備同名資料庫，
停止其他寫入來源後切換並完整重啟。不變更 schema，也不自動搬移資料庫。
位置設定持久化於固定啟動目錄 `config/storage-locations.json`，不寫入影片資料庫。

## 進階字幕工作欄位

遷移 0039 為 SubtitleJob 新增 refine、rerecognize（預設 false）；0040 新增
quality_report JSON（預設空物件）。模型準備工作使用 model: 白名單 key 作為
target、prepare 作為 mode，沿用工作 attempt、取消與心跳機制。

0041 新增 segmentation JSON（舊工作預設空物件，執行時採智慧分段預設）與
operation（預設 generate）；背景投遞使用持久化設定。quality_report 新增 timing
（來源分段、時間戳來源及警示）與 tracks（各語言閱讀速度／時長警示）。
原始 ASR 與 token 快取位於引擎資料目錄，格式及限制見 [字幕設計](subtitles.md)。

0042 新增 languages JSON（預設空陣列），保存選取語言供重試與背景任務使用。
舊工作後製未指定語言時沿用日文；版本備份保存在引擎資料目錄，最多五版，含字幕內容。

CUDA 運算紀錄使用既有 `quality_report.asr` JSON，保存所選模式、實際裝置、快取命中、
等待耗時與備援原因；不新增資料表或欄位，不需要新遷移。

`quality_report.timing.alignment_summary` 保存逐區間時間證據統計與降級原因；
舊結果可由已驗證辨識 checkpoint 恢復快取後更新統計，不改字幕檔或任務原完成時間。

Phase 4A 模型生命週期事件沿用 `quality_report.asr.events`，不增加欄位或遷移。

Phase 4B／4C 亦沿用既有 quality_report JSON，不新增資料庫遷移。
v2 視窗 checkpoint 是引擎資料目錄內的原子 JSON，包含內容雜湊及來源／模型／Backend 身分鍵；
舊檔通過重新驗證後可遷移。原始時間證據與異常原生輸出另行保留，不改使用者字幕。

Phase 5 無 Django 遷移，也不新增翻譯資料庫或改 SQLite 表欄位。
引擎既有 translations(key,text) 以 draft-v1:／refine-v1: 前綴區分階段鍵；
原雜湊鍵仍為完整結果。新列每階段提交，原版 reader 會忽略不認識的前綴而沿用完整列，
回退時不需刪除模型、ASR checkpoint 或字幕。快取列含對白，仍保存在既有引擎資料目錄。
Windows 本機固定磁碟可使用 WAL／FULL，仍為同一表格與原子交易；舊 reader 的 SQLite 支援 WAL。

Phase 5.8 沿用 quality_report JSON，新增可選 asr.performance（version=1）：
stages 的 calls／inclusive_seconds／exclusive_seconds、counts、native 與 asset_digests。
native 記錄程序牆鐘、視窗數、重試標記、CUDA0 證據及日誌 internal_ms；
不將 GPU 等待、原生載入和巢狀 bridge 計時重複相加。失敗工作也可保存此回條。
不新增遷移，不更動 checkpoint v2 身分或 translations(key,text)／WAL／FULL。

## 人物詞庫排除紀錄補充

每影片的 `entities/<影片路徑雜湊>.json` 沿用 version=1，新增可選的 `excluded` 清單；
舊詞庫載入時預設空清單，不需資料庫遷移。一般人物與排除資料分開管理但共用 revision、
每影片 OS 寫入鎖及原子檔案替換。排除資料包含原人物 ID、三語名稱、別名、UTC 排除時間與人工刪除來源。
排除紀錄不跨影片套用，不刪改 SRT、ASR 或翻譯快取。

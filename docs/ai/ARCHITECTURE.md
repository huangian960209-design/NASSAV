# 架构、依赖与风险边界

## 技术与调用链

- Vue 3 + Vite + Pinia + Vue Router + Axios；Tailwind 管理 UI 样式。版本以 `vue_frontend/package.json` 和锁文件为准。
- Django + DRF 提供 API，Channels 提供 WebSocket，Celery + Redis 处理异步任务；Python 依赖由 `django_backend/pyproject.toml` 和 `uv.lock` 管理。
- SQLite 为基础模式；PostgreSQL 为可选配置，细节见 `django_backend/doc/database.md`，不要假定当前环境已切换。
- Electron 桌面版管理本机服务与 HTTP/WS gateway；Web/Compose 与桌面运行方式不应同时写入同一 SQLite。
- API 传输扩展点位于 `vue_frontend/src/transport/`，源码与新版打包主应用均接入，默认 HTTP；`remote-access/` 提供 Agent、配对与云端信令，`remote-access/desktop/` 与 `desktop/src/main/remote-integration.ts` 管理桌面安全储存、背景主机及固定部署动作；PWA worker 适配媒体及原 fetch 链路。部署与验收边界见 [remote-access.md](../remote-access.md)，桌面入口与操作见 [remote-access-user-guide.md](../remote-access-user-guide.md)。

| 链路          | 依赖方向（路径以仓库根目录为基准）                                                                                                                 |
| ------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| 浏览器请求    | `vue_frontend/src/views/`、`components/` → `stores/` / `api/index.js` → `django_backend/django_project/urls.py` → `nassav/urls.py` → API 视图      |
| 资源添加/刷新 | `nassav/views.py` → `scrape_jobs.py` → `tasks.py` → `resource_service.py` → `source/` / `page_fetching/` → `resource_persistence.py` → `models.py` |
| 下载          | API → `tasks.py`（队列、锁、进度）→ `services.py`（VideoDownloadService）→ `m3u8downloader/` → `download_persistence.py`                           |
| 推荐          | API → `recommendation/manager.py` / 策略 → repository、反馈和种子；封面缓存由 `recommendation/cover_cache.py` 管理                                 |
| 数据表达      | `models.py` 为 ORM；`serializers.py` 及各域序列化模块负责输出；`migrations/` 管理 schema 演进                                                      |
| 任务通知      | `tasks.py` / `scrape_jobs.py` → Channels → `consumers.py`；前端 `stores/websocket.js`、`scrapeJobState.js` 与 `resource.js` 合并快照并恢复轮询     |
| 桌面运行      | `desktop/src/main/main.ts` → 服务管理/进程监督；`local-gateway.ts` 提供 UI 与同源 API/WS 代理                                                      |
| MCP           | `django_backend/django_project/mcp_server.py` → `nassav/mcp_service.py`；可选依赖与认证见 `doc/mcp-connector.md`                                   |

后端相对路径表述中的 `nassav/` 均位于 `django_backend/` 下。
更详细的资源、下载、推荐契约见 `django_backend/doc/p5-domain-boundaries.md`，不在此重复。

## 修改前检查

| 边界                         | 需要保护的行为 / 对照文档                                                                                 |
| ---------------------------- | --------------------------------------------------------------------------------------------------------- |
| 会话、CSRF、Origin、代理     | 同源 HTTP/WS 与登录过期处理；`docs/project-quality.md`、`django_backend/doc/interface.md`                 |
| 配置与多进程数据库           | API、三个 worker 使用相同配置与数据库；错误配置须明确失败；`django_backend/doc/configuration-contract.md` |
| 异步任务、Redis 与 WebSocket | 队列名、去重、锁清理、快照版本、终态和重试；前端不能用旧事件覆盖新状态                                    |
| 播放与本机文件               | HTTP Range、取消/清理、预读、观看进度与路径校验；同时验证下载影片和 X 影片串流                            |
| 删除、备份、扫描与身份修复   | 不针对正式媒体执行试验；管理命令可能写数据，先查参数、测试及数据库文档                                    |
| 浏览器抓取、Cookie、下载器   | 外站可变且涉及真实请求/文件；先运行离线测试，真实验收需明确来源与环境                                     |
| 公共 UI 与响应式布局         | 复用语义色彩和组件；相关手机/平板、播放、会话状态需回归                                                   |
| 打包与内嵌运行时             | 源码、前端 dist、桌面内嵌 backend 并非自动同步；按 `docs/desktop-windows.md` 的打包流程处理               |

架构索引不证明当前工作树已通过运行验收；按任务范围选择测试和现有验收文档。

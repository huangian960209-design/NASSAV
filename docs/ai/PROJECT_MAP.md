# 项目目录导航

下列路径均相对仓库根目录。按目录定位后再搜索，不逐个读取所有文件。

| 位置 | 用途 / 优先入口 |
| --- | --- |
| `AGENTS.md`、`django_backend/AGENT.md`、`vue_frontend/AGENT.md` | 仓库与子项目规范 |
| `django_backend/django_project/` | Django 配置、ASGI、Celery、启动命令；`settings.py`、`config_contract.py` |
| `django_backend/nassav/` | API、ORM、业务服务；`urls.py`、`views.py`、`models.py` |
| `django_backend/nassav/source/`、`page_fetching/` | 来源适配、Cookie、页面抓取 |
| `django_backend/nassav/recommendation/` | 推荐策略、反馈、种子与来源映射 |
| `django_backend/nassav/xvideo/` | 本机 X 影片扫描、信息、图片及串流 |
| `django_backend/nassav/migrations/` | 数据库迁移；不要以直接编辑正式数据库替代迁移 |
| `django_backend/config/` | 配置模板与示例；不默认读取真实 `config.yaml` |
| `django_backend/tests/`、`scripts/` | 测试与维护脚本，先查各自 `README.md` |
| `vue_frontend/src/` | `main.js` → `App.vue`；路由 `router/index.js`，请求 `api/index.js` |
| `vue_frontend/src/views/`、`components/` | 页面及公共 UI；详见 UI 索引 |
| `vue_frontend/src/stores/`、`composables/`、`lib/` | Pinia 状态、组合式逻辑、可测试工具 |
| `vue_frontend/src/focus-training/` | 专注训练相关实现 |
| `vue_frontend/tests/` | Node 测试；实际执行范围见 `package.json` |
| `vue_frontend/pwa/`、`public/` | PWA 与静态资源，媒体/字体/ZIP 不作为代码搜索入口 |
| `desktop/src/main/`、`desktop/src/renderer/` | Electron 服务管理、gateway、窗口与启动界面 |
| `desktop/scripts/`、`desktop/tests/` | 桌面构建/同步工具与 TypeScript 测试 |
| `TwitterMediaHarvest/` | 扩充功能源码，另有其自身 `AGENTS.md`；进入前先阅读 |
| `nassav-media-harvest-chrome/` | 扩充功能编译产物，优先回源码定位 |
| `scripts/` | `dev-local.ps1`、`run-check.mjs`、扩充功能打包等仓库工具 |
| `compose.yaml`、`compose.postgres.yaml` | 基础编排与 PostgreSQL 覆盖配置 |

## 现有文档入口

- 后端：`django_backend/doc/interface.md`、`database.md`、`configuration-contract.md`、`debug.md`。
- 业务边界：`django_backend/doc/p5-domain-boundaries.md`；运行安全：`docs/project-quality.md`。
- 部署：`django_backend/doc/compose-deployment.md`、`host-processes.md`。
- Windows：`docs/local-dev-windows.md`、`docs/desktop-windows.md`。
- PWA / 扩充功能：`docs/pwa.md`、`docs/media-harvest-download.md`。
- MCP：`django_backend/doc/mcp-connector.md`。

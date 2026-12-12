# 验证与调试指令

命令按工作目录执行；Windows 使用 PowerShell。依赖已安装时不要为普通文档修改重新安装或升级环境。
本页提供导航，不自动启动服务、迁移数据库、运行修复脚本或访问真实外站。

| 工作目录          | 命令                                                                                                   | 用途                                                                                               |
| ----------------- | ------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------- |
| 仓库根            | `git status --short`、`git diff --stat`                                                                | 确认已有变更与任务范围；大量变更时限制到目标路径                                                   |
| 仓库根            | `pre-commit run -a`                                                                                    | 必须执行的全仓检查；可能自动格式化，运行后复查差异                                                 |
| `django_backend/` | `uv run pytest tests/test_playback_progress.py -v`                                                     | 定向测试示例，替换为目标模块测试                                                                   |
| `django_backend/` | `uv run pytest tests/ -v`                                                                              | 完整后端测试；仅后端修改时优先补充                                                                 |
| `django_backend/` | `uv run --extra mcp pytest tests/ -v`                                                                  | 含可选 MCP 的完整验收，需相应依赖                                                                  |
| `django_backend/` | `uv run python -m compileall -q nassav django_project manage.py`                                       | 编译检查，与本地 hook 一致                                                                         |
| `vue_frontend/`   | `pnpm run lint`、`pnpm run lint:fix`                                                                   | ESLint 检查 / 自动修复；遵循子项目要求并复查修改                                                   |
| `vue_frontend/`   | `node --test tests/playback-progress.test.js`                                                          | 定向前端测试示例                                                                                   |
| `vue_frontend/`   | `pnpm run test`                                                                                        | 执行 `tests/*.test.js`；不包含 `.test.ts`                                                          |
| `vue_frontend/`   | `pnpm run build`、`pnpm run check`                                                                     | 由 `current-frontend.mjs` 建置唯一正式前端（保留版側邊欄宿主 + 首頁資訊流 + 照片庫 + 洞察）/ lint + JS 測試 + 建置 |
| `vue_frontend/`   | `corepack pnpm run build:insights`                                                                     | 仅构建新版桌面的洞察增量模块，不替换现有侧边栏                                                     |
| 仓库根            | `node desktop/scripts/install-insights-addon.mjs`、`node desktop/scripts/install-insights-backend.mjs` | 默认仅检查；`--apply` 更新工作区打包副本，`--target` 指定已安装副本；见 `docs/desktop-insights.md` |
| `desktop/`        | `corepack pnpm run test`、`corepack pnpm run typecheck`                                                | 桌面测试与类型检查                                                                                 |
| `desktop/`        | `corepack pnpm run check`                                                                              | 桌面 lint、测试、类型与构建                                                                        |
| `desktop/`        | `corepack pnpm run sync:shell`、`corepack pnpm run dist:win:fast`                                      | 快速同步 `app.asar`（~3 秒）與跳過高壓縮的快速 Windows 打包                                        |

## 运行与故障定位

- Windows 本机启动：根目录 `.\scripts\dev-local.ps1`；参数、先决条件、停止方式见 `docs/local-dev-windows.md`。脚本会同步依赖并迁移，执行前确认目标数据。
- 单独开发：在 `vue_frontend/` 执行 `pnpm run dev`，先准备新版侧边栏应用再提供服务；预览使用 `pnpm run preview`。两者不再加载旧 `src/App.vue`。API/WS 代理查 `vite.config.js`；不能据此推断后端及 worker 已运行。
- Compose：先查 `django_backend/doc/compose-deployment.md`，不要在共用 SQLite 的本机/桌面服务运行时再启动另一套服务。
- 桌面构建、同步 backend/frontend、安装包：按 `docs/desktop-windows.md` 与 `desktop/package.json`，不把 release 目录当源码修复。
- 扩充功能：根目录 `powershell -File scripts/package-media-harvest.ps1`；会安装锁定依赖并建置，细节见 `docs/media-harvest-download.md`。
- 后端测试隔离、外站测试开关和串流环境要求：`django_backend/tests/README.md`；调试端点：`django_backend/doc/debug.md`。
- pre-commit 的本地检查由 `scripts/run-check.mjs` 调度；定义以 `.pre-commit-config.yaml` 为准。当前根 hooks 不包含完整后端 pytest 或桌面检查，需要按改动补跑。

文档修改校验链接、路径及差异并运行必需的 pre-commit；功能修改先跑相关测试，再按公共模块风险扩大。
仅后续修改影响已验证范围或有未解决失败时重跑，不用缩短输出的方式隐藏退出码或错误。

## 硬链接容量统计

仓库根目录运行 `python scripts/disk_usage.py [目录] [--json]`，只读统计逐路径与硬链接去重容量；验证运行 `python -m unittest discover -s scripts -p test_disk_usage.py -v`。限制见 [Windows 本机开发](../local-dev-windows.md#容量统计保留硬链接)。

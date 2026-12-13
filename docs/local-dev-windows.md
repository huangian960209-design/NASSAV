# Windows 本机开发（不经 Docker）

`scripts/dev-local.ps1` 在 Windows 上为 Redis、Byparr、Ollama（若尚未运行）、Django API、三个 Celery worker、可选 Beat 和 Vite 各开一个 PowerShell 窗口（或 Windows Terminal 分页）。页面入口为 `http://127.0.0.1:9780`，API 为 `http://127.0.0.1:9790`，Byparr 为 `http://127.0.0.1:8192`，Ollama 为 `http://127.0.0.1:11434`。

## 一次性准备

- Python 依赖：`cd django_backend && uv sync`
- 前端依赖：`cd vue_frontend && corepack pnpm install`
- Redis 5 以上：`winget install --id taizod1024.redis-windows-fork -e`（免安装 zip，不需管理员；`Redis.Redis` 只有 3.0，版本过旧）
- ffmpeg：`winget install --id Gyan.FFmpeg -e`
- 下载器：将 [N_m3u8DL-RE v0.5.1-beta](https://github.com/nilaoda/N_m3u8DL-RE/releases/tag/v0.5.1-beta) 的 `win-x64` 包中的 `N_m3u8DL-RE.exe` 放到 `django_backend/tools/`，版本与容器镜像一致
- `django_backend/.env`：从 `.env.example` 复制后设置 `SECRET_KEY`，并加入 `CSRF_TRUSTED_ORIGINS=http://127.0.0.1:9780,http://localhost:9780`

与 Compose 共用数据时，在 `.env` 中将 `DATABASE_PATH` 与 `NASSAV_RESOURCE_DIR` 指向 `deploy-data/db/db.sqlite3` 与 `deploy-data/resource`。影片可使用 `NASSAV_VIDEO_DIR` 单独指定其他磁碟的目录；`VIDEO_HOST_DIR` 应指向相同目录，供「复制影片路径」功能使用。账号沿用 Compose 中创建的用户；若使用 `django_backend/` 下的新库，可直接于首次开启网页时在软件内自由设定管理员用户名与密码（或执行 `uv run python manage.py createsuperuser`）。配置文件使用 `django_backend/config/config.yaml`；需要通过 Cloudflare 时将 `BrowserFetch.Enable` 设为 `true`，`url` 保持 `http://127.0.0.1:8192`。

### Byparr（Cloudflare 挑战）

Jable 等站点对直连返回 Cloudflare 挑战页，需要 Byparr 用浏览器获取页面。脚本从 `%LOCALAPPDATA%\nassav-dev\byparr` 启动与 Compose 相同版本的 Byparr：

```powershell
winget install --id Python.Python.3.14 -e --scope user
$dir = "$env:LOCALAPPDATA\nassav-dev\byparr"
git clone --depth 1 --branch v3.0.4 https://github.com/ThePhaseless/Byparr $dir
cd $dir
uv sync --python "$env:LOCALAPPDATA\Programs\Python\Python314\python.exe" --no-python-downloads
.\.venv\Scripts\python.exe -m invisible_playwright fetch
```

Byparr 要求 Python 3.14。开启“智能应用控制”的 Windows 会阻止 uv 自动下载的未签名 Python（`os error 4551`），因此改用 python.org 的签名版本。不需要 Byparr 时运行 `.\scripts\dev-local.ps1 -NoByparr`。

### Ollama（标题翻译）

安装 Ollama 后，双击 `scripts\start-nassav.bat` 会在 11434 端口尚未监听时自动开一个 **NASSAV-ollama** 分页运行 `ollama serve`，并在启动 worker 前检查 `config.yaml` 中配置的翻译模型是否已下载（未安装时会提示运行 `manage.py ensure_ollama_model`）。若托盘版 Ollama 已在运行，脚本会跳过启动。执行 `.\scripts\dev-local.ps1 -Stop` 时，仅会结束**本次脚本启动**的 `ollama serve`，不会误关你手动打开的系统 Ollama。不需要翻译时可加 `-NoOllama`。

启用 `Proxy` 时，Django 会把代理地址中的 `127.0.0.1`/`localhost` 改写为 `host.docker.internal` 再交给 Byparr，这是为容器中的 Byparr 设计的；本机 Byparr 应在 `Proxy.url` 中使用宿主机的局域网地址。

## 启动与停止

```powershell
.\scripts\dev-local.ps1          # 启动全部服务（每个服务一个 PowerShell 窗口）
.\scripts\dev-local.ps1 -Beat    # 同时启动 Celery Beat（全系统只运行一个）
.\scripts\dev-local.ps1 -Stop    # 结束脚本启动的所有进程
```

**推荐：一个 Windows Terminal 窗口、每个服务一个分页**（工作列只占一个图标）：

```powershell
.\scripts\dev-local.ps1 -UseWindowsTerminal
```

或双击（等价于上述命令）：

```text
scripts\start-nassav.bat
```

需要 Beat 或跳过 Byparr / Ollama 时，可在 `.bat` 后加参数，例如 `scripts\start-nassav.bat -Beat`、`-NoByparr`、`-NoOllama`、`-Stop`。

执行策略阻止脚本时，使用 `powershell -ExecutionPolicy Bypass -File .\scripts\dev-local.ps1`。脚本启动前会执行 `uv sync --frozen` 和 `migrate`，并检查端口 6379、9790、9780 是否空闲。

`-UseWindowsTerminal` 需要已安装 [Windows Terminal](https://apps.microsoft.com/store/detail/windows-terminal/9N0DX20HK701) 且 `wt` 在 PATH 中。停止方式仍为 `.\scripts\dev-local.ps1 -Stop`（按后端/前端路径与端口特征结束进程树，而非单个 PowerShell PID）。

已安裝 Docker Desktop 但引擎未啟動時，本機模式會略過 Compose 容器檢查並繼續啟動；引擎可用且偵測到 NASSAV Compose 容器時仍會拒絕啟動，以免兩套服務同時寫入 SQLite。雙擊批次檔若遇到其他啟動錯誤，視窗會保留錯誤訊息並等待按鍵後才關閉。

## 与 Compose 版的差异

- 两者共用 `deploy-data` 的 SQLite 时不能同时运行；Compose 的 nassav 容器仍在运行时，脚本会拒绝启动，先执行 `docker compose stop`。
- worker 使用 `--pool=solo`：Celery 默认的 prefork 池不支持 Windows。
- 服务直接由 `.venv` 中的 Python 启动，不经 `uv run nassav-*`：这些入口使用 `os.execv`，在 Windows 上会让服务脱离所在窗口，Ctrl+C 与 `-Stop` 都无法结束它们。
- 仓库路径含有传统控制台代码页无法表示的字符，脚本为后端进程设置 `PYTHONUTF8=1`。
- curl_cffi 的 libcurl 无法打开该路径下 certifi 的 CA 文件（`curl: (77)`，所有 HTTPS 请求失败）；脚本将其复制到 `%LOCALAPPDATA%\nassav-dev\cacert.pem` 并设置 `CURL_CA_BUNDLE`。在脚本外手动运行后端时也需设置该变量。
- Redis 数据保存在 `%LOCALAPPDATA%\nassav-dev\redis`，与 Compose 的 `deploy-data/redis` 分开；队列中的未完成任务不会在两种运行方式间迁移。
- Byparr 监听 `127.0.0.1:8192`（Compose 内部为 `byparr:8191`）。

## 容量统计（保留硬链接）

在仓库根目录运行 `python scripts/disk_usage.py`，或指定目录：

```powershell
python scripts/disk_usage.py tmp
python scripts/disk_usage.py tmp --json
python -m unittest discover -s scripts -p test_disk_usage.py -v
```

此工具只读取文件元数据，不修改文件。它分别显示逐路径加总和按磁盘/文件 ID 去重后的逻辑容量；硬链接共用的文件只计一次，内容相同的独立副本仍分别计入。扫描跳过符号链接、目录联接及其他 reparse point，避免绕回或统计外部目录。读取失败会报告错误并以非零状态退出，扫描期间文件变化可能导致结果不完整。

去重容量不是可释放空间：压缩、稀疏文件及目录外的硬链接均会影响实际占用或删除后释放量。Windows Explorer 的文件夹属性仍可能重复计入硬链接，本工具不会改变它的显示。

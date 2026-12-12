# 搜索范围与输出规范

先从功能/UI 索引选择目录，再用 `rg` 查符号或文件名。无结果才扩大范围；不要先列出全仓所有文件。
以下只是搜索策略，不修改 `.gitignore`、读取权限或现有文件。

## 默认跳过

| 类型 | 本仓库位置 / 模式 |
| --- | --- |
| 依赖与缓存 | `**/node_modules/`、`**/.venv/`、`**/__pycache__/`、`**/.pytest_cache/`、`**/.ruff_cache/`、`**/.cache/`、`TwitterMediaHarvest/.yarn/` |
| 构建、安装与复制产物 | `**/dist/`、`**/coverage/`、`desktop/release*/`、`desktop/build/`、`nassav-media-harvest-chrome/`、`vue_frontend/public/extensions/`、`*.map` |
| 运行数据、媒体与大文件 | `deploy-data/`、后端运行资源/日志目录、`*.sqlite3*`、`*.mp4`、`*.m3u8`、`*.ts` 媒体分片、缩图、字体、ZIP、安装包 |
| 版本库及私人配置 | `.git/`、`.codex/`、`.env`、`secrets/`、真实 `config.yaml`；优先读取模板/示例 |

扩展名 `.ts` 同时用于 TypeScript 与媒体分片，不能全局排除；源码目录保留 `.ts`。
`build/` 可能包含构建源码/配置，按目录职责区分，不全局排除所有同名目录。
处理字体、图像、打包或运行日志任务时，仅有目的地读取相关资源，不把二进制和大日志全文送入上下文。

## 定向示例（仓库根目录）

```powershell
rg -n 'save_progress|PlaybackProgress' django_backend/nassav/playback_progress.py django_backend/tests/test_playback_progress.py
rg --files vue_frontend/src/components/theater vue_frontend/src/lib -g '*reel*' -g '*Theater*'
rg -n 'range|Range' django_backend/nassav/download_stream.py django_backend/tests/test_download_stream.py
rg --files desktop/src desktop/tests desktop/scripts -g '!*.map'
```

精确路径无需附加全仓排除参数。确需扩大到子项目时，显式限定源码根与类型，例如：

```powershell
rg -n 'lookahead' django_backend/nassav django_backend/tests -g '*.py'
rg -n 'playbackQueue' vue_frontend/src vue_frontend/tests -g '*.js' -g '*.vue' -g '*.ts'
```

大文件用命中行号读取局部；结果太多时缩小目录或符号，不仅截掉输出后继续猜测。
长检查日志写入临时目录，完成后保留退出码并先读末尾摘要，失败再定位具体错误；不得输出凭证。
不默认使用 `rg --no-ignore`、`rg --hidden` 或递归读取 `deploy-data/`；真实日志仅在诊断确有需要时查看并脱敏。

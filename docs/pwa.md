# NASSAV PWA 部署与验证

## 架构与范围

新增的可選 WebRTC 遠端模式由獨立 Agent 與已配對裝置啟用，見 [遠端存取部署](../remote-access/README.md)。
該模式下 `/nassav/api/` 由 Service Worker 交給頁面中的 DataChannel，包含按需影片 Range 與照片串流；
沒有遠端設定時仍使用本文件的同源 HTTP 行為。私人內容不會加入快取。

沿用 Vue 3、Vite、现有 Pinia、路由与登录门禁，不改变 API、数据库或播放器。
`vue_frontend/pwa/plugin.js` 在生产构建中生成带内容版本的 `sw.js`，无需新增运行时依赖。
开发模式不注册 Service Worker，避免缓存干扰热更新。HTTP 浏览仍可正常使用。

Manifest 提供名称、主题色、独立窗口模式及启动入口。PNG 图标沿用 `public/brand-mark.png`，
提供 192、512、180 尺寸和带安全留白的 maskable 图标。主题色对应现有深色背景变量。
Android 启动画面由浏览器根据 manifest 生成；iOS 使用系统启动画面和现有图标，进入页面后展示品牌连接画面，
不承诺各个 iOS 版本均显示自定义原生启动图片。保留原有页面转场，并遵守减少动画设置。
Standalone 模式标记在 `html[data-standalone]`，适配动态高度及四边 safe area。
不添加拦截触摸的滑动返回或下拉刷新，以免干扰影片进度和现有手势。

## 缓存与更新

- 只预缓存构建生成的 JS/CSS、无私人数据的 `index.html`、manifest 和安装图标。
- 不缓存影片、串流、Range 请求、照片、API、登录凭证、字体或跨域资源。
- 页面导航优先访问网络，网络失败时仅对现有应用路由返回缓存外壳；资源请求不会被替换为 HTML。
- 离线仅保证打开外壳及连接提示，不提供离线影片库；登录状态和私人内容仍须访问服务器。
- 前台每分钟、恢复网络及返回页面时检查连接；重连后恢复离线启动的登录门禁，并刷新待处理任务。
  WebSocket 继续使用原来的重连机制。不会自动重放修改请求或重新加载播放器。
- 新版本缓存完成后显示提示，不调用 `skipWaiting` 或自动刷新。
  关闭同源所有 NASSAV 标签页和主画面 App 后，再次打开即可激活新版，避免跨窗口中断播放。
- 仅清理以 `nassav-shell-` 开头的旧版应用缓存，不删除其他缓存或用户数据。

## 构建与本机验证

```powershell
cd vue_frontend
pnpm run build
pnpm exec vite preview --host 127.0.0.1 --port 4173
```

`localhost` / `127.0.0.1` 属于安全上下文，可在本机检查 manifest 和 Service Worker。
preview 仅用于静态构建验证，没有配置后端代理时，服务器连接提示会显示离线。
正式部署需将完整 `dist/` 放在站点根路径 `/`，保持 API、WebSocket 与前端同源。
不能仅发布 JS/CSS；须同步发布 `sw.js`、manifest、图标和 `index.html`。
nginx 两份配置已为 worker、HTML 和 manifest 设置重新验证响应头，worker 缺失时返回 404。
外层代理也须保留这些规则，不得把 worker 请求改写成 HTML。

## 手机与私有 HTTPS

手机访问 `http://192.168.x.x` 时通常无法注册 Service Worker；这不是可信任的 localhost。
使用现有私有 HTTPS 网关、Tailscale Serve，或 Caddy + 手机已信任的本机 CA。
不需要公开域名或公网访问，也不应绕过证书警告。本文不自动安装证书或改变网络暴露范围。
保持 `/nassav/api/`、`/nassav/ws/` 的同源代理与 WebSocket 升级头，继续使用当前后端主机、CSRF 配置。
可参考 `vue_frontend/nginx-http2.conf.example` 配置 TLS。
服务器电脑仍须开机，手机仍须能连到该私有网络。

- iOS：Safari 访问可信任 HTTPS 地址，分享 → 加入主画面 → 以网页 App 打开（如有）。
- Android：Chrome / Edge 访问地址，点击页面的安装按钮，或通过浏览器菜单安装。
- 已安装模式隐藏安装引导；普通 HTTP 环境的引导解释 HTTPS 要求。
- 浏览器是否提供安装事件由平台决定；不支持时保留手动安装说明。

## 回归验收

自动测试覆盖缓存白名单、API / 影片 / Range 透传、离线路由回退、缓存清理、内容版本及播放检测。
`pnpm run test`、`pnpm run build`、`pnpm run lint:fix` 与根目录 `pre-commit run -a` 为开发检查。

真实设备仍需验收：桌面、手机浏览器和安装后独立窗口的登录、列表、收藏、照片、设置与退出；
刘海屏横竖切换；后台恢复；影片播放、进度拖曳及 Range 206；电脑断网、服务器停止与恢复；
播放中发布新版，确认不刷新，并关闭所有窗口后重新打开确认新版。
Safari 的安装、系统启动画面和安全区域须在真实 iPhone/iPad 验证，桌面测试不能替代。

本次自动验证结果：前端 207 项测试通过（含 6 项 PWA 测试），生产构建及 ESLint 通过。
修正了现有精华片段测试的浮点精度断言，没有修改影片业务逻辑。
`pre-commit run -a` 的尝试被宿主不完整的 Git 环境配置阻挡，之后按用户要求跳过。
本机浏览器预览连接超时，尚未完成浏览器视觉验证和真实手机安装验收。

## 本次修改文件

- `vue_frontend/pwa/plugin.js`、`vue_frontend/pwa/worker.js`：构建及缓存策略。
- `vue_frontend/src/lib/pwa.js`、`vue_frontend/src/components/PwaStatus.vue`：注册、安装、连线与更新提示。
- `vue_frontend/src/App.vue`、`vue_frontend/src/styles/main.css`：品牌连接画面、状态组件与安全区域。
- `vue_frontend/index.html`、`vue_frontend/vite.config.js`：安装元数据和构建接入。
- `vue_frontend/public/manifest.webmanifest`、`vue_frontend/public/pwa/` 下四个 PNG：安装清单和图标。
- `vue_frontend/nginx.conf`、`vue_frontend/nginx-http2.conf.example`：更新响应头。
- `vue_frontend/tests/pwa.test.js`、`vue_frontend/tests/reel-feed.test.js`：PWA 回归及浮点断言修正。
- `vue_frontend/README.md`、`docs/pwa.md`：部署、限制、验收与变更说明。

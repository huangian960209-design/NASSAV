// Isolated UI acceptance surface. No Electron IPC, secrets, backend or cloud calls.
import http from 'node:http'
import { readFile } from 'node:fs/promises'
import path from 'node:path'
const root = path.resolve('dist')
const server = http.createServer(async (request, response) => {
  try {
    const url = new URL(request.url, 'http://127.0.0.1')
    const filename = path.resolve(root, '.' + decodeURIComponent(url.pathname))
    if (!filename.startsWith(root + path.sep)) throw new Error('path')
    let content = await readFile(filename)
    const extension = path.extname(filename)
    if (url.pathname.endsWith('/remote-settings.html')) {
      const mode = url.searchParams.get('state') || 'empty'
      const settings = {
        signalingOrigin: mode === 'empty' ? '' : 'https://signal.example.test',
        appOrigin: mode === 'empty' ? '' : 'https://pwa.example.test',
        workerName: 'test-worker',
        pagesProject: 'test-pages',
        agentPort: 9785,
        autoStart: false,
        keepInTray: false,
        restartOnFailure: false,
        turnEnabled: false,
        hasAdminToken: mode !== 'empty',
      }
      const state = {
        phase: mode === 'error' ? 'error' : 'stopped',
        settings,
        devices: {
          pending: [],
          devices:
            mode === 'paired'
              ? [{ id: 'synthetic-device-key', name: 'UI 測試裝置（假資料）' }]
              : [],
        },
        restarts: 0,
        lastError: mode === 'error' ? { message: 'UI 測試錯誤（合成狀態）', at: Date.now() } : null,
      }
      const setup = `<script>document.addEventListener('DOMContentLoaded',()=>{document.body.classList.toggle('light-mode', ${url.searchParams.get('theme') === 'light'});document.body.style.background='var(--bg-primary)'}); window.nassavDesktop={remote:async(action)=>{if(action==='status')return ${JSON.stringify(state)};throw new Error('此頁僅供 UI 驗收，不執行服務操作')}};</script>`
      content = Buffer.from(content.toString().replace('<head>', '<head>' + setup))
    }
    response.writeHead(200, {
      'Content-Type':
        {
          '.html': 'text/html',
          '.js': 'application/javascript',
          '.css': 'text/css',
          '.svg': 'image/svg+xml',
        }[extension] || 'application/octet-stream',
      'Cache-Control': 'no-store',
    })
    response.end(content)
  } catch {
    response.writeHead(404).end()
  }
})
server.listen(17891, '127.0.0.1', () =>
  console.log('Synthetic UI acceptance: http://127.0.0.1:17891/insights-addon/remote-settings.html')
)
process.stdin.on('data', () => server.close())

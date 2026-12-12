import { createReadStream } from 'node:fs'
import { access, readFile, rename, stat, writeFile } from 'node:fs/promises'
import { createServer, type IncomingMessage, ServerResponse } from 'node:http'
import path from 'node:path'
import httpProxy from 'http-proxy'

const DESKTOP_IMPORT_PATH = '/nassav/desktop/import/saved-playback-queues.json'
const DESKTOP_IMPORT_CORS_ORIGINS = new Set([
  'http://127.0.0.1:9780',
  'http://localhost:9780',
  'http://127.0.0.1:5173',
  'http://localhost:5173',
])

const MIME_TYPES: Record<string, string> = {
  '.css': 'text/css; charset=utf-8',
  '.html': 'text/html; charset=utf-8',
  '.ico': 'image/x-icon',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.webp': 'image/webp',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
}

export class LocalGateway {
  private readonly proxy: ReturnType<typeof httpProxy.createProxyServer>
  private server: ReturnType<typeof createServer> | null = null

  constructor(
    private readonly staticRoot: string,
    private readonly port: number,
    apiTarget = 'http://127.0.0.1:9790',
    private readonly savedQueuesImportFile: string | null = null,
    private readonly host = '127.0.0.1'
  ) {
    this.proxy = httpProxy.createProxyServer({
      target: apiTarget,
      changeOrigin: false,
      xfwd: true,
      ws: true,
    })
    this.proxy.on('error', (_error, _request, response) => {
      if (response instanceof ServerResponse) {
        if (!response.headersSent) {
          response.writeHead(502, {
            'Content-Type': 'text/plain; charset=utf-8',
          })
        }
        response.end('Nyxia API 尚未就緒')
      }
    })
  }

  async start(): Promise<void> {
    if (this.server) {
      return
    }
    await access(path.join(this.staticRoot, 'index.html'))
    const server = createServer((request, response) => {
      void this.handleRequest(request, response)
    })
    server.on('upgrade', (request, socket, head) => {
      if (request.url?.startsWith('/nassav/ws/')) {
        this.proxy.ws(request, socket, head)
      } else {
        socket.destroy()
      }
    })
    await new Promise<void>((resolve, reject) => {
      server.once('error', reject)
      server.listen(this.port, this.host, resolve)
    })
    this.server = server
  }

  async stop(): Promise<void> {
    if (!this.server) {
      return
    }
    const server = this.server
    this.server = null
    this.proxy.close()
    await new Promise<void>((resolve) => {
      const timer = setTimeout(() => resolve(), 2_000)
      server.close(() => {
        clearTimeout(timer)
        resolve()
      })
      // The desktop window keeps this server open. Waiting for it would block shutdown.
      server.closeAllConnections()
    })
  }

  private async handleRequest(request: IncomingMessage, response: ServerResponse): Promise<void> {
    const url = new URL(request.url ?? '/', `http://127.0.0.1:${this.port}`)
    const pathname = url.pathname
    if (pathname === DESKTOP_IMPORT_PATH) {
      await this.handleSavedQueuesImport(request, response)
      return
    }
    if (pathname.startsWith('/nassav/api/') || pathname === '/nassav/api') {
      this.proxy.web(request, response)
      return
    }

    let requested: string
    try {
      requested = decodeURIComponent(pathname)
    } catch {
      response.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' })
      response.end('無效的路徑編碼')
      return
    }
    const relative = requested === '/' ? 'index.html' : requested.slice(1)
    const candidate = path.resolve(this.staticRoot, relative)
    const root = `${path.resolve(this.staticRoot)}${path.sep}`
    const safeCandidate = candidate.startsWith(root) ? candidate : ''
    const filename =
      safeCandidate && (await isFile(safeCandidate))
        ? safeCandidate
        : path.join(this.staticRoot, 'index.html')
    const relFromRoot = path.relative(this.staticRoot, filename).replace(/\\/g, '/')
    const isImmutableAsset =
      relFromRoot.startsWith('assets/') || relFromRoot.startsWith('insights-addon/assets/')
    response.writeHead(200, {
      'Cache-Control': isImmutableAsset
        ? 'public, max-age=31536000, immutable'
        : 'no-cache',
      'Content-Type':
        MIME_TYPES[path.extname(filename).toLowerCase()] ?? 'application/octet-stream',
    })
    createReadStream(filename)
      .on('error', () => {
        if (!response.headersSent) {
          response.writeHead(404)
        }
        response.end()
      })
      .pipe(response)
  }

  private async handleSavedQueuesImport(
    request: IncomingMessage,
    response: ServerResponse
  ): Promise<void> {
    const origin = request.headers.origin
    if (origin && DESKTOP_IMPORT_CORS_ORIGINS.has(origin)) {
      response.setHeader('Access-Control-Allow-Origin', origin)
      response.setHeader('Vary', 'Origin')
      response.setHeader('Access-Control-Allow-Methods', 'GET, PUT, DELETE, OPTIONS')
      response.setHeader('Access-Control-Allow-Headers', 'Content-Type')
    }
    if (request.method === 'OPTIONS') {
      response.writeHead(204)
      response.end()
      return
    }
    if (!isLoopbackRemoteAddress(request.socket.remoteAddress)) {
      response.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' })
      response.end('僅允許本機存取桌面匯入端點')
      return
    }
    if (!this.savedQueuesImportFile) {
      response.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' })
      response.end('桌面匯入僅在 Nyxia Desktop 可用')
      return
    }
    if (request.method === 'GET') {
      try {
        const body = await readFile(this.savedQueuesImportFile, 'utf8')
        JSON.parse(body)
        response.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' })
        response.end(body)
      } catch {
        response.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' })
        response.end('找不到待匯入的收藏佇列檔案')
      }
      return
    }
    if (request.method === 'PUT') {
      let body: string
      try {
        body = await readRequestBody(request)
      } catch (error) {
        if (error instanceof PayloadTooLargeError) {
          response.writeHead(413, { 'Content-Type': 'text/plain; charset=utf-8' })
          response.end('請求內容過大')
          return
        }
        throw error
      }
      try {
        const parsed = JSON.parse(body)
        if (!Array.isArray(parsed)) {
          throw new Error('invalid')
        }
        await writeFile(this.savedQueuesImportFile, `${JSON.stringify(parsed, null, 2)}\n`, {
          encoding: 'utf8',
          mode: 0o600,
        })
        response.writeHead(204)
        response.end()
      } catch {
        response.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' })
        response.end('請提供 JSON 陣列格式的收藏佇列')
      }
      return
    }
    if (request.method === 'DELETE') {
      try {
        await access(this.savedQueuesImportFile)
        const archived = `${this.savedQueuesImportFile}.imported`
        await rename(this.savedQueuesImportFile, archived)
        response.writeHead(204)
        response.end()
      } catch {
        response.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' })
        response.end('找不到待匯入的收藏佇列檔案')
      }
      return
    }
    response.writeHead(405, { 'Content-Type': 'text/plain; charset=utf-8' })
    response.end('不支援的方法')
  }
}

const MAX_IMPORT_BODY_BYTES = 5 * 1024 * 1024

class PayloadTooLargeError extends Error {}

function isLoopbackRemoteAddress(address: string | undefined): boolean {
  if (!address) return false
  return address === '127.0.0.1' || address === '::1' || address === '::ffff:127.0.0.1'
}

function readRequestBody(
  request: IncomingMessage,
  maxBytes = MAX_IMPORT_BODY_BYTES
): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = []
    let total = 0
    let settled = false
    request.on('data', (chunk) => {
      if (settled) return
      const buf = Buffer.from(chunk)
      total += buf.length
      if (total > maxBytes) {
        settled = true
        request.resume()
        reject(new PayloadTooLargeError())
        return
      }
      chunks.push(buf)
    })
    request.on('end', () => {
      if (!settled) resolve(Buffer.concat(chunks).toString('utf8'))
    })
    request.on('error', (error) => {
      if (!settled) reject(error)
    })
  })
}

async function isFile(filename: string): Promise<boolean> {
  try {
    return (await stat(filename)).isFile()
  } catch {
    return false
  }
}

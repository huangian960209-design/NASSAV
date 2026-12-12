// Manual browser smoke test only: synthetic backend, temporary keys, loopback listeners.
// Usage: node tests/browser-fixture.mjs. Stop with Ctrl+C. Never serves the real library.
import { createServer } from 'node:http'
import { readFile, mkdtemp, rm, writeFile } from 'node:fs/promises'
import path from 'node:path'
import os from 'node:os'
import { fileURLToPath } from 'node:url'
import { WebSocketServer } from 'ws'
import worker, { SignalRoom } from '../cloud/worker.js'
import { randomToken } from '../shared/identity.js'
import { createAgent } from '../agent/server.mjs'

const root = fileURLToPath(new URL('../..', import.meta.url))
const directory = await mkdtemp(path.join(os.tmpdir(), 'nassav-remote-browser-'))
const hostOrigin = 'http://127.0.0.1:17885'
const appOrigin = 'http://127.0.0.1:17886'
const cloudOrigin = 'http://127.0.0.1:17887'
const admin = randomToken()
const rooms = new Map()
const sockets = new Set()
const env = {
  ADMIN_TOKEN: admin,
  ALLOWED_ORIGINS: hostOrigin + ',' + appOrigin + ',http://127.0.0.1:17888',
  ROOMS: {
    idFromName: (name) => name,
    get(name) {
      if (!rooms.has(name)) {
        const values = new Map()
        const connected = []
        const state = {
          storage: {
            get: async (key) => structuredClone(values.get(key)),
            put: async (key, value) => values.set(key, structuredClone(value)),
            setAlarm: async () => {},
          },
          getWebSockets: () => connected.filter((ws) => ws.readyState === 1),
        }
        state.storage.transaction = (callback) => callback(state.storage)
        rooms.set(name, { object: new SignalRoom(state, {}), connected })
      }
      return { fetch: (request) => rooms.get(name).object.fetch(request) }
    },
  },
}
const backend = createServer((request, response) => {
  response.writeHead(200, {
    'Content-Type': 'application/json',
    'Set-Cookie': 'csrftoken=test-only; Path=/',
  })
  response.end(
    JSON.stringify({
      code: 200,
      message: 'success',
      data: { authenticated: false, testFixture: true },
    })
  )
})
await new Promise((resolve) => backend.listen(0, '127.0.0.1', resolve))
const cloud = createServer((request, response) => {
  void (async () => {
    const chunks = []
    for await (const chunk of request) chunks.push(chunk)
    const result = await worker.fetch(
      new Request(cloudOrigin + request.url, {
        method: request.method,
        headers: request.headers,
        body: ['GET', 'HEAD'].includes(request.method) ? undefined : Buffer.concat(chunks),
      }),
      env
    )
    response.writeHead(result.status, Object.fromEntries(result.headers))
    response.end(Buffer.from(await result.arrayBuffer()))
  })().catch(() => {
    response.writeHead(500)
    response.end()
  })
})
const wss = new WebSocketServer({ noServer: true })
cloud.on('upgrade', (request, socket, head) => {
  const room = rooms.get(request.url.match(/^\/signal\/([\w-]{43})$/)?.[1])
  if (!room || !env.ALLOWED_ORIGINS.split(',').includes(request.headers.origin)) {
    socket.destroy()
    return
  }
  wss.handleUpgrade(request, socket, head, (ws) => {
    sockets.add(ws)
    const wrapper = {
      attachment: {
        role: null,
        peer: randomToken(),
        created: Date.now(),
        window: Date.now(),
        count: 0,
      },
      get readyState() {
        return ws.readyState
      },
      serializeAttachment(value) {
        this.attachment = structuredClone(value)
      },
      deserializeAttachment() {
        return structuredClone(this.attachment)
      },
      send: (value) => ws.send(value),
      close: (code, reason) => ws.close(code, reason),
    }
    room.connected.push(wrapper)
    ws.on('message', (data) => {
      void room.object.webSocketMessage(wrapper, data.toString())
    })
    ws.on('close', (code) => {
      sockets.delete(ws)
      room.object.webSocketClose(wrapper, code)
    })
  })
})
await new Promise((resolve) => cloud.listen(17887, '127.0.0.1', resolve))
const staticRoot = path.join(root, 'vue_frontend/dist')
const app = createServer((request, response) => {
  void (async () => {
    const name = decodeURIComponent(new URL(request.url, appOrigin).pathname)
    const filename = path.resolve(staticRoot, name === '/' ? 'index.html' : name.slice(1))
    if (!filename.startsWith(staticRoot + path.sep)) throw new Error('Invalid path')
    const data = await readFile(filename)
    response.writeHead(200, {
      'Content-Type':
        { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png' }[
          path.extname(filename)
        ] || 'application/octet-stream',
      'Cache-Control': 'no-store',
    })
    response.end(data)
  })().catch(() => {
    response.writeHead(404)
    response.end()
  })
})
await new Promise((resolve) => app.listen(17886, '127.0.0.1', resolve))
const agent = await createAgent({
  stateFile: path.join(directory, 'state.json'),
  backend: `http://127.0.0.1:${backend.address().port}`,
  signaling: cloudOrigin,
  publicOrigin: appOrigin,
  cloudAdminToken: admin,
})
const controlUrl = await agent.start(17885)
if (process.env.NYXIA_REMOTE_TEST_RECEIPT) {
  const receipt = path.resolve(process.env.NYXIA_REMOTE_TEST_RECEIPT)
  if (!receipt.startsWith(path.resolve(os.tmpdir()) + path.sep))
    throw new Error('Test receipt must stay in temporary storage')
  await writeFile(
    receipt,
    JSON.stringify({
      cloudOrigin,
      appOrigin,
      backend: `http://127.0.0.1:${backend.address().port}`,
      admin,
    }),
    { mode: 0o600 }
  )
}
console.log('Synthetic loopback test; no real library: ' + controlUrl)
console.log('Client: ' + appOrigin + '/insights-addon/remote.html')
let stopping = false
async function stop() {
  if (stopping) return
  stopping = true
  await agent.stop()
  for (const socket of sockets) socket.terminate()
  await new Promise((resolve) => wss.close(resolve))
  for (const server of [cloud, app, backend]) {
    server.closeAllConnections()
    await new Promise((resolve) => server.close(resolve))
  }
  if (!directory.startsWith(path.join(os.tmpdir(), 'nassav-remote-browser-')))
    throw new Error('Unsafe temporary directory')
  await rm(directory, { recursive: true, force: true })
  process.exit()
}
process.stdin.setEncoding('utf8')
process.stdin.on('data', (value) => {
  if (value.trim() === 'quit') void stop()
})
for (const event of ['SIGINT', 'SIGTERM'])
  process.once(event, () => {
    void stop()
  })

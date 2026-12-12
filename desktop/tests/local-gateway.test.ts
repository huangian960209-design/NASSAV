import assert from 'node:assert/strict'
import { mkdir, mkdtemp, writeFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import net from 'node:net'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { LocalGateway } from '../src/main/local-gateway.js'

test('serves SPA fallback and proxies API requests', async (context) => {
  const staticRoot = await mkdtemp(path.join(os.tmpdir(), 'nassav-gateway-'))
  await writeFile(path.join(staticRoot, 'index.html'), '<html><body>NASSAV shell</body></html>')
  await writeFile(path.join(staticRoot, 'brand-mark.png'), 'png')
  await mkdir(path.join(staticRoot, 'assets'), { recursive: true })
  await writeFile(path.join(staticRoot, 'assets', 'app-123.js'), 'console.log(1)')
  const backendPort = await reservePort()
  const gatewayPort = await reservePort()
  const backend = createServer((request, response) => {
    response.setHeader('Content-Type', 'application/json')
    response.end(JSON.stringify({ path: request.url }))
  })
  await listen(backend, backendPort)
  const importFile = path.join(staticRoot, 'saved-playback-queues.import.json')
  const gateway = new LocalGateway(
    staticRoot,
    gatewayPort,
    `http://127.0.0.1:${backendPort}`,
    importFile
  )
  await gateway.start()
  context.after(async () => {
    await gateway.stop()
    await new Promise<void>((resolve) => backend.close(() => resolve()))
  })

  const page = await fetch(`http://127.0.0.1:${gatewayPort}/resources/ABC-123`)
  assert.equal(page.status, 200)
  assert.equal(page.headers.get('cache-control'), 'no-cache')
  assert.match(await page.text(), /NASSAV shell/)

  const brandMark = await fetch(`http://127.0.0.1:${gatewayPort}/brand-mark.png`)
  assert.equal(brandMark.status, 200)
  assert.equal(brandMark.headers.get('cache-control'), 'no-cache')

  const hashedAsset = await fetch(`http://127.0.0.1:${gatewayPort}/assets/app-123.js`)
  assert.equal(hashedAsset.status, 200)
  assert.equal(hashedAsset.headers.get('cache-control'), 'public, max-age=31536000, immutable')

  const api = await fetch(`http://127.0.0.1:${gatewayPort}/nassav/api/auth/session`)
  assert.deepEqual(await api.json(), {
    path: '/nassav/api/auth/session',
  })

  const upload = await fetch(
    `http://127.0.0.1:${gatewayPort}/nassav/desktop/import/saved-playback-queues.json`,
    {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify([
        {
          id: 'sq-test',
          name: '測試',
          createdAt: '2026-01-01T00:00:00.000Z',
          updatedAt: '2026-01-01T00:00:00.000Z',
          items: [{ avid: 'ABC-123', title: 'T', hasVideo: true }],
          settings: {
            autoPlayNext: true,
            skipOnFailure: true,
            playSegmentsOnly: false,
            randomSegmentPlayback: false,
          },
        },
      ]),
    }
  )
  assert.equal(upload.status, 204)

  const imported = await fetch(
    `http://127.0.0.1:${gatewayPort}/nassav/desktop/import/saved-playback-queues.json`
  )
  assert.equal(imported.status, 200)
  const payload = await imported.json()
  assert.equal(payload[0].name, '測試')

  const malformed = await fetch(`http://127.0.0.1:${gatewayPort}/%E0%A4%A`)
  assert.equal(malformed.status, 400)

  const oversized = await fetch(
    `http://127.0.0.1:${gatewayPort}/nassav/desktop/import/saved-playback-queues.json`,
    {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: 'a'.repeat(5 * 1024 * 1024 + 64),
    }
  )
  assert.equal(oversized.status, 413)
})

test('stop returns while a client connection is still open', async () => {
  const staticRoot = await mkdtemp(path.join(os.tmpdir(), 'nassav-gateway-stop-'))
  await writeFile(path.join(staticRoot, 'index.html'), '<html></html>')
  const gatewayPort = await reservePort()
  const gateway = new LocalGateway(staticRoot, gatewayPort)
  await gateway.start()
  const socket = net.connect(gatewayPort, '127.0.0.1')
  await new Promise<void>((resolve, reject) => {
    socket.once('connect', () => resolve())
    socket.once('error', reject)
  })
  const started = Date.now()
  await gateway.stop()
  assert.ok(Date.now() - started < 1_500)
  socket.destroy()
})

function reservePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = net.createServer()
    server.once('error', reject)
    server.listen(0, '127.0.0.1', () => {
      const address = server.address()
      assert.ok(address && typeof address !== 'string')
      const port = address.port
      server.close(() => resolve(port))
    })
  })
}

function listen(server: ReturnType<typeof createServer>, port: number): Promise<void> {
  return new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(port, '127.0.0.1', resolve)
  })
}

import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createServer } from 'node:http'
import { WebSocketServer } from 'ws'
import { ApiBridge } from '../agent/api-bridge.mjs'
import { TaskBridge } from '../agent/task-bridge.mjs'

test('task notifications use isolated session cookies, preserve auth close code and stop after revocation', async () => {
  const server = createServer((request, response) => {
    response.writeHead(200, { 'Content-Type': 'application/json' })
    response.end('{}')
  })
  const wss = new WebSocketServer({ noServer: true })
  const cookies = []
  let backendSocket
  server.on('upgrade', (request, socket, head) => {
    assert.equal(request.url, '/nassav/ws/tasks/')
    cookies.push(request.headers.cookie)
    wss.handleUpgrade(request, socket, head, (ws) => {
      backendSocket = ws
      ws.send('{"type":"progress"}')
    })
  })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  const authority = { requireSession: (session) => ({ device: session }) }
  const bridge = new ApiBridge({ authority, backend: `http://127.0.0.1:${server.address().port}` })
  bridge.sessions.set('phone', {
    device: 'phone',
    cookies: new Map([['sessionid', 'remote-only']]),
    active: new Set(),
    boot: Promise.resolve(),
  })
  const tasks = new TaskBridge(bridge)
  try {
    await tasks.request('phone', { action: 'open' })
    const result = await tasks.request('phone', { action: 'poll' })
    assert.deepEqual(cookies, ['sessionid=remote-only'])
    assert.equal(JSON.parse(result.events[0].data).type, 'progress')
    backendSocket.close(4401, 'Expired')
    const closed = await tasks.request('phone', { action: 'poll' })
    assert.equal(closed.events[0].code, 4401)
    await tasks.request('phone', { action: 'open' })
    tasks.revoke('phone')
    assert.equal(tasks.sockets.size, 0)
  } finally {
    for (const session of tasks.sockets.keys()) tasks.close(session)
    for (const ws of wss.clients) ws.terminate()
    await new Promise((resolve) => wss.close(resolve))
    server.closeAllConnections()
    await new Promise((resolve) => server.close(resolve))
  }
})

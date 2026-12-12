import assert from 'node:assert/strict'
import { test } from 'node:test'
import worker, { SignalRoom } from '../cloud/worker.js'
import { randomToken } from '../shared/identity.js'

function fixture() {
  const values = new Map()
  const sockets = []
  const state = {
    storage: {
      get: async (key) => structuredClone(values.get(key)),
      put: async (key, value) => values.set(key, structuredClone(value)),
      setAlarm: async () => {},
    },
    getWebSockets: () => sockets,
  }
  state.storage.transaction = (callback) => callback(state.storage)
  const room = new SignalRoom(state, {})
  const socket = () => {
    const ws = {
      readyState: 1,
      messages: [],
      attachment: { peer: randomToken(), created: Date.now(), window: Date.now(), count: 0 },
      deserializeAttachment() {
        return structuredClone(this.attachment)
      },
      serializeAttachment(value) {
        this.attachment = structuredClone(value)
      },
      send(value) {
        this.messages.push(JSON.parse(value))
      },
      close() {
        this.readyState = 3
      },
    }
    sockets.push(ws)
    return ws
  }
  return { room, state, socket }
}

test('signaling authenticates roles, binds sender identity and rejects oversized and unauthenticated traffic', async () => {
  const { room, socket } = fixture()
  const hostToken = randomToken(),
    clientToken = randomToken()
  assert.equal(
    (
      await room.fetch(
        new Request('https://room/init', {
          method: 'POST',
          body: JSON.stringify({ hostToken, clientToken }),
        })
      )
    ).status,
    200
  )
  const host = socket(),
    client = socket(),
    bad = socket()
  await room.webSocketMessage(host, JSON.stringify({ type: 'auth', token: hostToken }))
  await room.webSocketMessage(client, JSON.stringify({ type: 'auth', token: clientToken }))
  assert.equal(host.messages.at(-1).type, 'join')
  await room.webSocketMessage(client, JSON.stringify({ peer: 'forged', data: { proof: 'test' } }))
  assert.equal(host.messages.at(-1).peer, client.attachment.peer)
  await room.webSocketMessage(
    host,
    JSON.stringify({ peer: client.attachment.peer, data: { type: 'challenge' } })
  )
  assert.equal(client.messages.at(-1).data.type, 'challenge')
  await room.webSocketMessage(bad, '{"data":"unauthenticated"}')
  assert.equal(bad.readyState, 3)
  await room.webSocketMessage(client, 'x'.repeat(100001))
  assert.equal(client.readyState, 3)
})

test('device signaling credentials require host grant, survive hibernation state, and revoke independently', async () => {
  const { room, state, socket } = fixture()
  const hostToken = randomToken(),
    clientToken = randomToken(),
    device = randomToken()
  await room.fetch(
    new Request('https://room/init', {
      method: 'POST',
      body: JSON.stringify({ hostToken, clientToken }),
    })
  )
  const access = (token, action) =>
    room.fetch(
      new Request('https://room/access', {
        method: 'POST',
        headers: { Authorization: 'Bearer ' + token },
        body: JSON.stringify({ action, device }),
      })
    )
  assert.equal((await access(clientToken, 'grant')).status, 401)
  const { token } = await (await access(hostToken, 'grant')).json()
  const client = socket()
  const restored = new SignalRoom(state, {})
  await restored.webSocketMessage(client, JSON.stringify({ type: 'auth', token }))
  assert.equal(client.attachment.device, device)
  const ice = () =>
    restored.fetch(
      new Request('https://room/ice', { headers: { Authorization: 'Bearer ' + token } })
    )
  assert.equal((await ice()).status, 200)
  await access(hostToken, 'revoke')
  assert.equal(client.readyState, 3)
  assert.equal((await ice()).status, 401)
  const guest = await (
    await restored.fetch(
      new Request('https://room/ice', { headers: { Authorization: 'Bearer ' + clientToken } })
    )
  ).json()
  assert.ok(guest.iceServers.every((server) => !server.credential))
})

test('worker restricts origins and room provisioning to server-side admin token', async () => {
  const env = { ADMIN_TOKEN: randomToken(), ALLOWED_ORIGINS: 'https://app.test' }
  assert.equal(
    (await worker.fetch(new Request('https://signal.test/rooms', { method: 'POST' }), env)).status,
    401
  )
  assert.equal(
    (
      await worker.fetch(
        new Request('https://signal.test/rooms', {
          method: 'POST',
          headers: { Origin: 'https://evil.test' },
        }),
        env
      )
    ).status,
    403
  )
})

test('new invitation rotates guest credentials and expires them without expiring paired devices', async () => {
  const { room, state } = fixture()
  const hostToken = randomToken(),
    clientToken = randomToken()
  await room.fetch(
    new Request('https://room/init', {
      method: 'POST',
      body: JSON.stringify({ hostToken, clientToken }),
    })
  )
  const invitation = await (
    await room.fetch(
      new Request('https://room/access', {
        method: 'POST',
        headers: { Authorization: 'Bearer ' + hostToken },
        body: '{"action":"invite"}',
      })
    )
  ).json()
  const ice = (token) =>
    room.fetch(new Request('https://room/ice', { headers: { Authorization: 'Bearer ' + token } }))
  assert.equal((await ice(clientToken)).status, 401)
  assert.equal((await ice(invitation.token)).status, 200)
  const credentials = await state.storage.get('credentials')
  credentials.guestExpires = Date.now() - 1
  await state.storage.put('credentials', credentials)
  assert.equal((await ice(invitation.token)).status, 401)
  assert.equal((await ice(hostToken)).status, 200)
})

test('TURN can be disabled per room even if provider secrets exist; health reports a real protocol identity', async () => {
  const { room, state } = fixture()
  room.env = { TURN_KEY_ID: 'test-key', TURN_KEY_API_TOKEN: 'test-secret' }
  const hostToken = randomToken(),
    clientToken = randomToken()
  await room.fetch(
    new Request('https://room/init', {
      method: 'POST',
      body: JSON.stringify({ hostToken, clientToken, allowTurn: false }),
    })
  )
  const result = await (
    await room.fetch(
      new Request('https://room/ice', { headers: { Authorization: 'Bearer ' + hostToken } })
    )
  ).json()
  assert.ok(
    result.iceServers.every((item) => !item.credential && !String(item.urls).includes('turn:'))
  )
  const change = await room.fetch(
    new Request('https://room/access', {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + hostToken },
      body: '{"action":"turn","enabled":true}',
    })
  )
  assert.equal(change.status, 200)
  assert.equal((await state.storage.get('credentials')).allowTurn, true)
  const health = await worker.fetch(new Request('https://signal.test/health'), {
    ALLOWED_ORIGINS: '',
  })
  assert.deepEqual(await health.json(), { service: 'nyxia-remote-signal', protocol: 1 })
})

import { hash, randomToken } from '../shared/identity.js'

const json = (data, status = 200) =>
  Response.json(data, { status, headers: { 'Cache-Control': 'no-store' } })
const bearer = (request) => request.headers.get('Authorization')?.replace(/^Bearer /, '')

export default {
  async fetch(request, env) {
    const url = new URL(request.url)
    const origins = (env.ALLOWED_ORIGINS || '')
      .split(',')
      .map((v) => v.trim())
      .filter(Boolean)
    const origin = request.headers.get('Origin')
    const cors =
      origin && origins.includes(origin)
        ? { 'Access-Control-Allow-Origin': origin, Vary: 'Origin' }
        : {}
    if (origin && !origins.includes(origin)) return json({ error: 'Origin denied' }, 403)
    if (request.method === 'OPTIONS')
      return new Response(null, {
        status: 204,
        headers: {
          ...cors,
          'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
          'Access-Control-Allow-Headers': 'Authorization, Content-Type',
        },
      })
    let response
    if (request.method === 'GET' && url.pathname === '/health')
      return json({ service: 'nyxia-remote-signal', protocol: 1 })
    if (request.method === 'POST' && url.pathname === '/rooms') {
      if (!env.ADMIN_TOKEN || (await hash(bearer(request) || '')) !== (await hash(env.ADMIN_TOKEN)))
        return json({ error: 'Unauthorized' }, 401)
      const room = randomToken()
      const hostToken = randomToken()
      const clientToken = randomToken()
      let allowTurn = true
      if (request.headers.get('content-type')?.includes('application/json'))
        allowTurn = (await request.json()).allowTurn !== false
      const stub = env.ROOMS.get(env.ROOMS.idFromName(room))
      const result = await stub.fetch(
        new Request('https://room/init', {
          method: 'POST',
          body: JSON.stringify({ hostToken, clientToken, allowTurn }),
        })
      )
      if (!result.ok) return json({ error: 'Room unavailable' }, 503)
      response = json({ room, hostToken, clientToken })
    } else {
      const match = url.pathname.match(/^\/(signal|ice|access)\/([\w-]{43})$/)
      if (!match) return json({ error: 'Not found' }, 404)
      const stub = env.ROOMS.get(env.ROOMS.idFromName(match[2]))
      response = await stub.fetch(new Request(`https://room/${match[1]}`, request))
    }
    if (response.status === 101) return response
    return new Response(response.body, {
      status: response.status,
      headers: { ...Object.fromEntries(response.headers), ...cors },
    })
  },
}

export class SignalRoom {
  constructor(state, env) {
    this.state = state
    this.env = env
  }

  async fetch(request) {
    const path = new URL(request.url).pathname
    if (path === '/init' && request.method === 'POST') {
      if (await this.state.storage.get('credentials'))
        return json({ error: 'Already initialized' }, 409)
      const { hostToken, clientToken, allowTurn = true } = await request.json()
      await this.state.storage.put('credentials', {
        host: await hash(hostToken),
        client: await hash(clientToken),
        guestExpires: Date.now() + 300000,
        allowTurn,
        expires: Date.now() + 30 * 86400000,
      })
      return json({ ok: true })
    }
    const credentials = await this.state.storage.get('credentials')
    if (!credentials || credentials.expires < Date.now())
      return json({ error: 'Room expired' }, 410)
    if (path === '/access' && request.method === 'POST') {
      if (!(await this.allowAuthAttempt())) return json({ error: 'Rate limit' }, 429)
      if ((await hash(bearer(request) || '')) !== credentials.host) {
        await this.recordAuthFailure()
        return json({ error: 'Unauthorized' }, 401)
      }
      const { action, device, enabled } = await request.json()
      if (action === 'turn') {
        if (typeof enabled !== 'boolean') return json({ error: 'Invalid TURN setting' }, 400)
        credentials.allowTurn = enabled
        await this.state.storage.put('credentials', credentials)
        return json({ ok: true })
      }
      if (action === 'invite') {
        const token = randomToken()
        credentials.client = await hash(token)
        credentials.guestExpires = Date.now() + 300000
        await this.state.storage.put('credentials', credentials)
        for (const socket of this.state.getWebSockets()) {
          const attachment = socket.deserializeAttachment()
          if (attachment?.role === 'client' && !attachment.device)
            socket.close(4003, 'Invitation replaced')
        }
        return json({ token })
      }
      if (!/^[\w-]{43}$/.test(device) || !['grant', 'revoke'].includes(action))
        return json({ error: 'Invalid device' }, 400)
      if (action === 'revoke') {
        await this.state.storage.transaction(async (tx) => {
          const current = (await tx.get('devices')) || {}
          delete current[device]
          await tx.put('devices', current)
        })
        for (const socket of this.state.getWebSockets())
          if (socket.deserializeAttachment()?.device === device)
            socket.close(4003, 'Device revoked')
        return json({ ok: true })
      }
      const token = randomToken()
      const digest = await hash(token)
      const granted = await this.state.storage.transaction(async (tx) => {
        const current = (await tx.get('devices')) || {}
        if (!current[device] && Object.keys(current).length >= 16) return false
        current[device] = digest
        await tx.put('devices', current)
        return true
      })
      if (!granted) return json({ error: 'Device limit' }, 429)
      return json({ token })
    }
    if (path === '/ice') {
      if (!(await this.allowAuthAttempt())) return json({ error: 'Rate limit' }, 429)
      const token = await hash(bearer(request) || '')
      const devices = (await this.state.storage.get('devices')) || {}
      if (token === credentials.client && credentials.guestExpires < Date.now()) {
        await this.recordAuthFailure()
        return json({ error: 'Invitation expired' }, 401)
      }
      if (![credentials.host, credentials.client, ...Object.values(devices)].includes(token)) {
        await this.recordAuthFailure()
        return json({ error: 'Unauthorized' }, 401)
      }
      if (
        credentials.allowTurn === false ||
        token === credentials.client ||
        !this.env.TURN_KEY_ID ||
        !this.env.TURN_KEY_API_TOKEN
      )
        return json({ iceServers: [{ urls: 'stun:stun.cloudflare.com:3478' }] })
      const permitted = await this.state.storage.transaction(async (tx) => {
        const key = 'ice-' + token
        let quota = await tx.get(key)
        if (!quota || quota.expires < Date.now()) quota = { expires: Date.now() + 60000, count: 0 }
        if (++quota.count > 10) return false
        await tx.put(key, quota)
        return true
      })
      if (!permitted) return json({ error: 'ICE rate limit' }, 429)
      const result = await fetch(
        `https://rtc.live.cloudflare.com/v1/turn/keys/${encodeURIComponent(this.env.TURN_KEY_ID)}/credentials/generate-ice-servers`,
        {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${this.env.TURN_KEY_API_TOKEN}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ ttl: 600 }),
        }
      )
      if (!result.ok) return json({ error: 'ICE service unavailable' }, 503)
      const data = await result.json()
      return json({ iceServers: data.iceServers })
    }
    if (path !== '/signal' || request.headers.get('Upgrade')?.toLowerCase() !== 'websocket')
      return json({ error: 'WebSocket required' }, 426)
    const sockets = this.state.getWebSockets()
    const unauthCount = sockets.filter((ws) => !ws.deserializeAttachment()?.role).length
    if (sockets.length >= 12 || unauthCount >= 4) return json({ error: 'Connection limit' }, 429)
    const pair = new WebSocketPair()
    const [client, server] = Object.values(pair)
    this.state.acceptWebSocket(server)
    server.serializeAttachment({
      role: null,
      peer: randomToken(),
      created: Date.now(),
      window: Date.now(),
      count: 0,
    })
    await this.state.storage.setAlarm(Date.now() + 10000)
    return new Response(null, { status: 101, webSocket: client })
  }

  async webSocketMessage(socket, message) {
    const attachment = socket.deserializeAttachment()
    try {
      if (typeof message !== 'string' || message.length > 100000) throw new Error('Invalid signal')
      const now = Date.now()
      const credentials = await this.state.storage.get('credentials')
      if (!credentials || credentials.expires < now) throw new Error('Expired')
      if (attachment.role === 'client' && !attachment.device && credentials.guestExpires < now)
        throw new Error('Invitation expired')
      if (attachment.window + 60000 < now) {
        attachment.window = now
        attachment.count = 0
      }
      if (++attachment.count > 60) throw new Error('Rate limit')
      const data = JSON.parse(message)
      if (!attachment.role) {
        if (now - attachment.created > 10000 || data.type !== 'auth')
          throw new Error('Authentication required')
        if (!(await this.allowAuthAttempt())) throw new Error('Rate limit')
        const token = await hash(data.token || '')
        const devices = (await this.state.storage.get('devices')) || {}
        const device = Object.keys(devices).find((id) => devices[id] === token)
        const role =
          token === credentials.host
            ? 'host'
            : (token === credentials.client && credentials.guestExpires >= now) || device
              ? 'client'
              : null
        if (!role) {
          await this.recordAuthFailure()
          throw new Error('Unauthorized')
        }
        if (role === 'host')
          for (const previous of this.state.getWebSockets()) {
            if (previous !== socket && previous.deserializeAttachment()?.role === 'host')
              previous.close(4000, 'Host replaced')
          }
        attachment.role = role
        attachment.device = device || null
        socket.serializeAttachment(attachment)
        socket.send(JSON.stringify({ type: 'ready', peer: attachment.peer }))
        if (role === 'client')
          this.host()?.send(JSON.stringify({ type: 'join', peer: attachment.peer }))
        return
      }
      socket.serializeAttachment(attachment)
      if (data.type === 'ping') {
        socket.send('{"type":"pong"}')
        return
      }
      if (attachment.role === 'host') {
        const target = this.state.getWebSockets().find((ws) => {
          const a = ws.deserializeAttachment()
          return a?.role === 'client' && a.peer === data.peer
        })
        target?.send(JSON.stringify({ type: 'signal', data: data.data }))
      } else {
        const host = this.host()
        if (!host) {
          socket.send('{"type":"offline"}')
          return
        }
        host.send(JSON.stringify({ type: 'signal', peer: attachment.peer, data: data.data }))
      }
    } catch {
      socket.close(4003, 'Signal rejected')
    }
  }

  async allowAuthAttempt() {
    const quota = await this.state.storage.get('auth-failures')
    return !quota || quota.expires < Date.now() || quota.count < 20
  }

  async recordAuthFailure() {
    await this.state.storage.transaction(async (tx) => {
      const now = Date.now()
      let quota = await tx.get('auth-failures')
      if (!quota || quota.expires < now) quota = { expires: now + 60000, count: 0 }
      quota.count += 1
      await tx.put('auth-failures', quota)
    })
  }

  host() {
    return this.state
      .getWebSockets()
      .find((ws) => ws.deserializeAttachment()?.role === 'host' && ws.readyState === 1)
  }

  webSocketClose(socket, code) {
    const attachment = socket.deserializeAttachment()
    if (attachment?.role === 'client') {
      try {
        this.host()?.send(JSON.stringify({ type: 'leave', peer: attachment.peer }))
      } catch {
        /* host closed */
      }
    }
    try {
      socket.close(code === 1006 ? 1000 : code)
    } catch {
      /* already closed */
    }
  }

  webSocketError(socket) {
    this.webSocketClose(socket, 1000)
  }

  async alarm() {
    const now = Date.now()
    const credentials = await this.state.storage.get('credentials')
    for (const socket of this.state.getWebSockets()) {
      const a = socket.deserializeAttachment()
      if (!credentials || credentials.expires < now || (!a?.role && now - a.created >= 10000))
        socket.close(4003, 'Expired')
    }
    if (this.state.getWebSockets().some((socket) => !socket.deserializeAttachment()?.role))
      await this.state.storage.setAlarm(now + 10000)
  }
}

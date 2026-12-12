// Node >=22. Usage and environment settings: ../README.md. No public listener.
import { createServer } from 'node:http'
import { readFile, writeFile, mkdir, rename } from 'node:fs/promises'
import { fileURLToPath, pathToFileURL } from 'node:url'
import path from 'node:path'
import { createIdentity, hash, randomToken } from '../shared/identity.js'
import { signalingOrigin } from '../shared/signaling.js'
import { DeviceAuthority } from './authority.mjs'
import { ApiBridge } from './api-bridge.mjs'
import { TaskBridge } from './task-bridge.mjs'

const root = fileURLToPath(new URL('../..', import.meta.url))

async function readJson(request) {
  const chunks = []
  let size = 0
  for await (const chunk of request) {
    size += chunk.length
    if (size > 1500000) throw new Error('Request too large')
    chunks.push(chunk)
  }
  return JSON.parse(Buffer.concat(chunks).toString() || '{}')
}

export async function createAgent(options = {}) {
  const stateFile = options.stateFile || path.join(root, 'remote-access/.data/state.json')
  let state
  try {
    const data = await readFile(stateFile)
    state = JSON.parse(options.stateCodec ? options.stateCodec.decode(data) : data.toString('utf8'))
  } catch (error) {
    if (error.code !== 'ENOENT') throw error
    const identity = await createIdentity(true)
    state = {
      privateKey: await crypto.subtle.exportKey('jwk', identity.privateKey),
      publicKey: identity.publicKey,
      devices: {},
      room: null,
    }
  }
  const identity = {
    publicKey: state.publicKey,
    privateKey: await crypto.subtle.importKey(
      'jwk',
      state.privateKey,
      { name: 'ECDSA', namedCurve: 'P-256' },
      false,
      ['sign']
    ),
  }
  state.signalTokens ||= {}
  state.revocations ||= []
  let writes = Promise.resolve()
  const save = () => {
    const serialized = JSON.stringify(state)
    writes = writes
      .catch(() => {})
      .then(async () => {
        await mkdir(path.dirname(stateFile), { recursive: true, mode: 0o700 })
        await writeFile(
          stateFile + '.tmp',
          options.stateCodec ? options.stateCodec.encode(serialized) : serialized,
          { mode: 0o600 }
        )
        await rename(stateFile + '.tmp', stateFile)
      })
    return writes
  }
  await save()
  const authority = new DeviceAuthority({
    identity,
    devices: state.devices,
    save: async (devices) => {
      state.devices = devices
      await save()
    },
  })
  const bridge = new ApiBridge({ authority, backend: options.backend || 'http://127.0.0.1:9790' })
  const tasks = new TaskBridge(bridge)
  const localToken = randomToken()
  const tokenHash = await hash(localToken)
  const staticRoot = options.staticRoot || path.join(root, 'vue_frontend/insights-dist')
  const cloudOrigin = options.signaling ? signalingOrigin(options.signaling) : null
  const publicOrigin = options.publicOrigin ? signalingOrigin(options.publicOrigin) : null
  const cloudAccess = async (action, device, extra = {}) => {
    if (!state.room || !cloudOrigin) throw new Error('Signaling not configured')
    const result = await fetch(cloudOrigin + '/access/' + state.room.room, {
      method: 'POST',
      headers: {
        Authorization: 'Bearer ' + state.room.hostToken,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ action, device, ...extra }),
      signal: AbortSignal.timeout(15000),
      redirect: 'error',
    })
    if (!result.ok) throw new Error('Cannot update signaling device access')
    return result.json()
  }
  const granting = new Map()
  const deviceSignalToken = async (device) => {
    if (state.signalTokens[device]) return state.signalTokens[device]
    if (!granting.has(device))
      granting.set(
        device,
        (async () => {
          const grant = await cloudAccess('grant', device)
          if (!/^[\w-]{43}$/.test(grant.token)) throw new Error('Invalid device signaling token')
          if (!authority.devices[device]) {
            await cloudAccess('revoke', device)
            throw new Error('Device revoked')
          }
          state.signalTokens[device] = grant.token
          await save()
          return grant.token
        })().finally(() => granting.delete(device))
      )
    return granting.get(device)
  }
  const server = createServer((request, response) => {
    void (async () => {
      const origin = `http://127.0.0.1:${server.address().port}`
      const url = new URL(request.url, origin)
      const reply = (value, status = 200) => {
        response.writeHead(status, {
          'Content-Type': 'application/json',
          'Cache-Control': 'no-store',
          'X-Content-Type-Options': 'nosniff',
        })
        response.end(JSON.stringify(value))
      }
      if (
        request.headers.host !== new URL(origin).host ||
        (request.headers.origin && request.headers.origin !== origin)
      )
        return reply({ error: 'Origin denied' }, 403)
      if (url.pathname.startsWith('/control/')) {
        if (
          (await hash(request.headers.authorization?.replace(/^Bearer /, '') || '')) !== tokenHash
        )
          return reply({ error: 'Unauthorized' }, 401)
        if (request.method === 'GET' && url.pathname === '/control/state')
          return reply(authority.state())
        if (request.method === 'GET' && url.pathname === '/control/config')
          return reply({
            publicKey: identity.publicKey,
            room: state.room,
            signaling: cloudOrigin,
            publicOrigin,
            configured: Boolean(cloudOrigin && publicOrigin && options.cloudAdminToken),
          })
        if (
          request.method !== 'POST' ||
          request.headers.origin !== origin ||
          !request.headers['content-type']?.startsWith('application/json')
        )
          return reply({ error: 'JSON POST required' }, 403)
        const body = await readJson(request)
        switch (url.pathname) {
          case '/control/room': {
            if (!cloudOrigin || !publicOrigin || !options.cloudAdminToken)
              throw new Error('Configure the signaling and PWA origins first')
            if (
              !state.room ||
              state.room.signaling !== cloudOrigin ||
              state.room.created + 29 * 86400000 < Date.now()
            ) {
              const result = await fetch(cloudOrigin + '/rooms', {
                method: 'POST',
                headers: {
                  Authorization: 'Bearer ' + options.cloudAdminToken,
                  'Content-Type': 'application/json',
                },
                body: JSON.stringify({ allowTurn: options.allowTurn !== false }),
                signal: AbortSignal.timeout(15000),
                redirect: 'error',
              })
              if (!result.ok) throw new Error('Cannot register signaling room')
              const room = await result.json()
              if (
                ['room', 'hostToken', 'clientToken'].some((key) => !/^[\w-]{43}$/.test(room[key]))
              )
                throw new Error('Invalid room credentials')
              state.room = { ...room, signaling: cloudOrigin, created: Date.now() }
              state.signalTokens = {}
              state.revocations = []
              await save()
            }
            if (typeof options.allowTurn === 'boolean')
              await cloudAccess('turn', undefined, { enabled: options.allowTurn })
            return reply(state.room)
          }
          case '/control/invite': {
            if (!state.room || !publicOrigin) throw new Error('Start the host first')
            const invitation = await cloudAccess('invite')
            if (!/^[\w-]{43}$/.test(invitation.token))
              throw new Error('Invalid invitation credential')
            state.room.clientToken = invitation.token
            await save()
            const invite = authority.createInvite()
            const profile = {
              signaling: cloudOrigin,
              room: state.room.room,
              token: state.room.clientToken,
              publicKey: identity.publicKey,
              invite: invite.token,
            }
            const link =
              publicOrigin +
              '/insights-addon/remote.html#pair=' +
              encodeURIComponent(JSON.stringify(profile))
            return reply({ link, expires: invite.expires })
          }
          case '/control/challenge':
            return reply(authority.challenge(state.room?.room, body.peer))
          case '/control/offer':
            return reply(await authority.offer(body))
          case '/control/approve':
            return reply(await authority.approve(body.pending, body.name))
          case '/control/answer': {
            const entry = authority.requireSession(body.session)
            const token = await deviceSignalToken(entry.device)
            if (!/^[\w-]{43}$/.test(token)) throw new Error('Invalid device signaling token')
            return reply(await authority.answer(body.session, body.sdp, token))
          }
          case '/control/revoke': {
            await authority.revoke(body.device)
            bridge.revoke(body.device)
            tasks.revoke(body.device)
            delete state.signalTokens[body.device]
            if (state.room && cloudOrigin && !state.revocations.includes(body.device))
              state.revocations.push(body.device)
            await save()
            await revokeCloudAccess()
            return reply({
              ok: true,
              cloudRevocationPending: state.revocations.includes(body.device),
            })
          }
          case '/control/disconnect':
            tasks.close(body.session)
            bridge.close(body.session)
            authority.disconnect(body.session)
            return reply({ ok: true })
          case '/control/request': {
            const controller = new AbortController()
            request.on('aborted', () => controller.abort())
            response.on('close', () => controller.abort())
            let result
            if (body.request?.kind === 'socket')
              result = await tasks.request(body.session, body.request, controller.signal)
            else if (body.request?.kind === 'body-read')
              result = await bridge.readStream(body.session, body.request.stream, controller.signal)
            else if (body.request?.kind === 'body-close') {
              authority.requireSession(body.session)
              bridge.closeStream(body.session, body.request.stream)
              result = { ok: true }
            } else result = await bridge.request(body.session, body.request, controller.signal)
            const requestPath = String(body.request?.path || '')
              .split('?')[0]
              .replace(/\/+$/, '')
            if (requestPath === '/nassav/api/auth/logout')
              tasks.revoke(authority.requireSession(body.session).device)
            return reply(result)
          }
          default:
            return reply({ error: 'Not found' }, 404)
        }
      }
      if (request.method !== 'GET' || url.search) return reply({ error: 'Not found' }, 404)
      const relative =
        url.pathname === '/' ? 'remote.html' : decodeURIComponent(url.pathname).slice(1)
      const filename = path.resolve(staticRoot, relative)
      if (!filename.startsWith(path.resolve(staticRoot) + path.sep))
        return reply({ error: 'Not found' }, 404)
      let bytes
      try {
        bytes = await readFile(filename)
      } catch {
        return reply({ error: 'Build the remote UI first' }, 404)
      }
      const mime = {
        '.js': 'text/javascript',
        '.css': 'text/css',
        '.html': 'text/html',
        '.png': 'image/png',
      }[path.extname(filename)]
      if (!mime) return reply({ error: 'Not found' }, 404)
      response.writeHead(200, {
        'Content-Type': mime,
        'Cache-Control': 'no-store',
        'Referrer-Policy': 'no-referrer',
        'X-Content-Type-Options': 'nosniff',
        'Content-Security-Policy': `default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self' ${cloudOrigin || ''} ${cloudOrigin?.replace(/^http/, 'ws') || ''}; frame-ancestors 'none'; base-uri 'none'; form-action 'none'`,
      })
      response.end(bytes)
    })().catch(() => {
      if (!response.headersSent)
        response.writeHead(400, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' })
      response.end('{"error":"Request rejected; check configuration or pairing state"}')
    })
  })
  let revoking = false
  async function revokeCloudAccess() {
    if (revoking) return
    revoking = true
    try {
      for (const device of [...state.revocations]) {
        try {
          await cloudAccess('revoke', device)
          state.revocations = state.revocations.filter((id) => id !== device)
          await save()
        } catch {
          /* Local access is already denied; retry cloud revocation. */
        }
      }
    } finally {
      revoking = false
    }
  }
  let revocationTimer
  return {
    authority,
    bridge,
    tasks,
    server,
    async start(port = 9785) {
      await new Promise((resolve, reject) => {
        server.once('error', reject)
        server.listen(port, '127.0.0.1', resolve)
      })
      revocationTimer = setInterval(() => {
        void revokeCloudAccess()
      }, 30000)
      revocationTimer.unref()
      void revokeCloudAccess()
      return `http://127.0.0.1:${server.address().port}/#host=${localToken}`
    },
    async stop() {
      clearInterval(revocationTimer)
      for (const session of tasks.sockets.keys()) tasks.close(session)
      for (const session of bridge.sessions.keys()) bridge.close(session)
      for (const state of bridge.deviceJars.values()) state.cookies.clear()
      bridge.deviceJars.clear()
      authority.sessions.clear()
      server.closeAllConnections()
      await new Promise((resolve) => server.close(resolve))
    },
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  const agent = await createAgent({
    backend: process.env.NYXIA_REMOTE_BACKEND || process.env.NASSAV_REMOTE_BACKEND,
    signaling: process.env.NYXIA_SIGNALING_ORIGIN || process.env.NASSAV_SIGNALING_ORIGIN,
    publicOrigin: process.env.NYXIA_REMOTE_APP_ORIGIN || process.env.NASSAV_REMOTE_APP_ORIGIN,
    cloudAdminToken:
      process.env.NYXIA_SIGNALING_ADMIN_TOKEN || process.env.NASSAV_SIGNALING_ADMIN_TOKEN,
  })
  console.log('Open this local control page and keep it open while remote access is enabled:')
  console.log(
    await agent.start(
      Number(process.env.NYXIA_REMOTE_PORT || process.env.NASSAV_REMOTE_PORT || 9785)
    )
  )
  for (const event of ['SIGINT', 'SIGTERM'])
    process.once(event, () => {
      void agent.stop().then(() => process.exit())
    })
}

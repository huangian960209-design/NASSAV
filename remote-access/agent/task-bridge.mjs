import WebSocket from 'ws'

/** Fixed task endpoint only. Cookie jars and sockets are scoped to one device session. */
export class TaskBridge {
  constructor(bridge) {
    this.bridge = bridge
    this.sockets = new Map()
  }

  close(session) {
    const entry = this.sockets.get(session)
    if (!entry) return
    this.sockets.delete(session)
    clearTimeout(entry.idle)
    entry.socket.terminate()
    entry.wake?.()
  }

  revoke(device) {
    for (const [session, entry] of this.sockets) if (entry.device === device) this.close(session)
  }

  async request(session, input, signal) {
    const identity = this.bridge.authority.requireSession(session)
    if (!['open', 'poll', 'close'].includes(input.action))
      throw new Error('Unknown socket operation')
    if (input.action === 'close') {
      this.close(session)
      return { events: [] }
    }
    if (input.action === 'open') {
      this.close(session)
      await this.bridge.request(
        session,
        { method: 'GET', path: '/nassav/api/auth/session' },
        signal
      )
      this.bridge.authority.requireSession(session)
      const jar = this.bridge.sessions.get(session)
      const cookies = [...jar.cookies].map(([key, value]) => `${key}=${value}`).join('; ')
      const socket = new WebSocket(
        this.bridge.backend.replace(/^http/, 'ws') + '/nassav/ws/tasks/',
        {
          headers: { Cookie: cookies, Origin: this.bridge.backend },
          handshakeTimeout: 5000,
          maxPayload: 1024 * 1024,
          followRedirects: false,
        }
      )
      const entry = {
        socket,
        device: identity.device,
        events: [],
        bytes: 0,
        wake: null,
        closed: false,
        idle: null,
      }
      this.sockets.set(session, entry)
      const push = (event) => {
        if (entry.closed) return
        entry.bytes += JSON.stringify(event).length
        if (entry.bytes > 1024 * 1024 || entry.events.length >= 500) {
          socket.terminate()
          return
        }
        entry.events.push(event)
        entry.wake?.()
      }
      socket.on('message', (data, binary) => {
        if (binary) {
          socket.terminate()
          return
        }
        push({ type: 'message', data: data.toString() })
      })
      socket.on('close', (code) => {
        push({ type: 'close', code })
        entry.closed = true
        entry.wake?.()
      })
      socket.on('error', () => {
        push({ type: 'close', code: 1006 })
        entry.closed = true
        entry.wake?.()
      })
      const abort = () => this.close(session)
      signal?.addEventListener('abort', abort, { once: true })
      try {
        await new Promise((resolve, reject) => {
          socket.once('open', resolve)
          socket.once('error', reject)
          socket.once('close', () => reject(new Error('Task socket closed')))
          if (signal?.aborted) {
            abort()
            reject(new Error('Cancelled'))
          }
        })
        this.bridge.authority.requireSession(session)
        entry.idle = setTimeout(() => this.close(session), 45000)
        return { events: [] }
      } catch (error) {
        this.close(session)
        throw error
      } finally {
        signal?.removeEventListener('abort', abort)
      }
    }
    const entry = this.sockets.get(session)
    if (!entry) throw new Error('Task socket closed')
    if (entry.wake) throw new Error('Concurrent task polls forbidden')
    clearTimeout(entry.idle)
    entry.idle = setTimeout(() => this.close(session), 45000)
    if (!entry.events.length && !entry.closed)
      await new Promise((resolve) => {
        const done = () => {
          clearTimeout(timer)
          signal?.removeEventListener('abort', done)
          entry.wake = null
          resolve()
        }
        const timer = setTimeout(done, 20000)
        entry.wake = done
        signal?.addEventListener('abort', done, { once: true })
        if (signal?.aborted) done()
      })
    this.bridge.authority.requireSession(session)
    if (signal?.aborted) throw new Error('Cancelled')
    const events = entry.events.splice(0)
    entry.bytes = 0
    if (entry.closed || this.sockets.get(session) !== entry) {
      this.close(session)
      if (!events.some((e) => e.type === 'close')) events.push({ type: 'close', code: 1000 })
    }
    return { events }
  }
}

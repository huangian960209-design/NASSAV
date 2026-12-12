import { getRemotePeer, isRemoteMode } from './remote-connection.js'

class RemoteTaskSocket extends EventTarget {
  constructor(url) {
    super()
    this.url = url
    this.readyState = 0
    this.controller = new AbortController()
    this.peer = null
    void this.connect()
  }

  emit(type, event = new Event(type)) {
    this.dispatchEvent(event)
    this['on' + type]?.(event)
  }

  async connect() {
    try {
      this.peer = await getRemotePeer()
      if (this.readyState !== 0) return
      await this.peer.request(
        { kind: 'socket', action: 'open' },
        { signal: this.controller.signal, timeout: 15000 }
      )
      if (this.readyState !== 0) return
      this.readyState = 1
      this.emit('open')
      while (this.readyState === 1) {
        const { events } = await this.peer.request(
          { kind: 'socket', action: 'poll' },
          { signal: this.controller.signal, timeout: 30000 }
        )
        for (const event of events) {
          if (this.readyState !== 1) break
          if (event.type === 'message')
            this.emit('message', new MessageEvent('message', { data: event.data }))
          else if (event.type === 'close') this.close(event.code)
        }
      }
    } catch {
      if (this.readyState !== 3) {
        this.emit('error')
        this.close(1006)
      }
    }
  }

  close(code = 1000) {
    if (this.readyState === 3) return
    this.readyState = 3
    this.controller.abort()
    void this.peer?.request({ kind: 'socket', action: 'close' }, { timeout: 5000 }).catch(() => {})
    this.emit('close', new CloseEvent('close', { code, wasClean: code === 1000 }))
  }

  send() {
    throw new Error('Task notifications are receive-only')
  }
}

export function createTaskSocket(url, protocols) {
  if (!isRemoteMode()) return new WebSocket(url, protocols)
  const target = new URL(url, location.href)
  if (
    target.host !== location.host ||
    target.pathname !== '/nassav/ws/tasks/' ||
    target.search ||
    target.hash ||
    protocols
  )
    throw new Error('Unsupported remote WebSocket endpoint')
  return new RemoteTaskSocket(url)
}

const MAX_MESSAGE = 12 * 1024 * 1024
const CHUNK = 3000
const MAX_PENDING = 8

/** Reliable, ordered DataChannel RPC. Bounded buffers; never replays a request. */
export class DataPeer {
  constructor(channel, handler = null) {
    this.channel = channel
    this.handler = handler
    this.pending = new Map()
    this.incoming = new Map()
    this.running = new Map()
    this.buffered = 0
    this.closed = false
    channel.bufferedAmountLowThreshold = 65536
    this.onMessage = (event) => {
      void this.receive(event.data).catch(() => this.close())
    }
    this.onClose = () => this.close()
    channel.addEventListener('message', this.onMessage)
    channel.addEventListener('close', this.onClose)
    channel.addEventListener('error', this.onClose)
  }

  async write(frame, signal) {
    if (this.closed || this.channel.readyState !== 'open' || signal?.aborted)
      throw new Error('Connection closed or request cancelled')
    if (this.channel.bufferedAmount > 262144) {
      await new Promise((resolve, reject) => {
        const finish = (error) => {
          clearTimeout(timer)
          this.channel.removeEventListener('bufferedamountlow', ready)
          this.channel.removeEventListener('close', closed)
          signal?.removeEventListener('abort', closed)
          error ? reject(error) : resolve()
        }
        const ready = () => finish()
        const closed = () => finish(new Error('Connection closed or request cancelled'))
        const timer = setTimeout(() => finish(new Error('DataChannel send timed out')), 15000)
        this.channel.addEventListener('bufferedamountlow', ready, { once: true })
        this.channel.addEventListener('close', closed, { once: true })
        signal?.addEventListener('abort', closed, { once: true })
        if (signal?.aborted || this.closed) closed()
      })
    }
    if (this.closed || signal?.aborted) throw new Error('Connection closed or request cancelled')
    this.channel.send(JSON.stringify(frame))
  }

  async send(id, type, value, signal) {
    const text = JSON.stringify(value)
    if (text.length > MAX_MESSAGE) throw new Error('Message too large')
    const total = Math.max(1, Math.ceil(text.length / CHUNK))
    for (let index = 0; index < total; index++) {
      await this.write(
        { v: 1, id, type, index, total, data: text.slice(index * CHUNK, (index + 1) * CHUNK) },
        signal
      )
    }
  }

  request(value, { signal, timeout = 30000 } = {}) {
    if (this.closed || this.pending.size >= MAX_PENDING || signal?.aborted)
      return Promise.reject(new Error('Connection unavailable or request cancelled'))
    const id = crypto.randomUUID()
    return new Promise((resolve, reject) => {
      const controller = new AbortController()
      const finish = (error, result) => {
        if (!this.pending.delete(id)) return
        clearTimeout(timer)
        signal?.removeEventListener('abort', cancel)
        controller.abort()
        this.drop(id)
        error ? reject(error) : resolve(result)
      }
      const cancel = () => {
        if (!this.closed && this.channel.readyState === 'open') {
          try {
            this.channel.send(JSON.stringify({ v: 1, type: 'cancel', id }))
          } catch {
            /* closed */
          }
        }
        finish(new Error(signal?.aborted ? 'Request cancelled' : 'Request timed out'))
      }
      const timer = setTimeout(cancel, Math.min(Math.max(timeout || 30000, 1), 180000))
      this.pending.set(id, { finish })
      signal?.addEventListener('abort', cancel, { once: true })
      void this.send(id, 'request', value, controller.signal).catch((error) => finish(error))
    })
  }

  drop(id) {
    const entry = this.incoming.get(id)
    if (!entry) return
    clearTimeout(entry.timer)
    this.buffered -= entry.size
    this.incoming.delete(id)
  }

  async receive(data) {
    if (this.closed) return
    if (typeof data !== 'string' || data.length > 16000) throw new Error('Invalid frame')
    const frame = JSON.parse(data)
    if (frame.v !== 1 || typeof frame.id !== 'string' || !/^[\da-f-]{36}$/.test(frame.id))
      throw new Error('Invalid request ID')
    const { id, type } = frame
    if (type === 'cancel') {
      this.drop(id)
      this.running.get(id)?.abort()
      return
    }
    if (
      !['request', 'response'].includes(type) ||
      typeof frame.data !== 'string' ||
      frame.data.length > CHUNK ||
      !Number.isInteger(frame.total) ||
      frame.total < 1 ||
      frame.total > Math.ceil(MAX_MESSAGE / CHUNK) ||
      !Number.isInteger(frame.index) ||
      frame.index < 0 ||
      frame.index >= frame.total
    )
      throw new Error('Invalid chunk')
    if (type === 'response' && !this.pending.has(id)) return // Ignore late response after cancellation.
    if (type === 'request' && !this.handler) throw new Error('Unexpected request')
    let entry = this.incoming.get(id)
    if (!entry) {
      if (this.incoming.size >= MAX_PENDING || frame.index !== 0 || this.running.has(id))
        throw new Error('Request limit')
      entry = {
        type,
        total: frame.total,
        chunks: [],
        size: 0,
        timer: setTimeout(() => this.close(), 30000),
      }
      this.incoming.set(id, entry)
    }
    if (entry.type !== type || entry.total !== frame.total || frame.index !== entry.chunks.length)
      throw new Error('Out of order chunk')
    entry.size += frame.data.length
    this.buffered += frame.data.length
    if (entry.size > MAX_MESSAGE || this.buffered > MAX_MESSAGE)
      throw new Error('Receive buffer limit')
    entry.chunks.push(frame.data)
    if (entry.chunks.length !== entry.total) return
    const value = JSON.parse(entry.chunks.join(''))
    this.drop(id)
    if (type === 'response') {
      this.pending
        .get(id)
        ?.finish(value.error ? new Error(String(value.error).slice(0, 200)) : null, value.result)
      return
    }
    if (this.running.size >= MAX_PENDING) throw new Error('Request limit')
    const controller = new AbortController()
    this.running.set(id, controller)
    try {
      const result = await this.handler(value, controller.signal)
      if (!controller.signal.aborted) await this.send(id, 'response', { result }, controller.signal)
    } catch {
      if (!controller.signal.aborted && !this.closed)
        await this.send(id, 'response', { error: 'Remote request failed' }, controller.signal)
    } finally {
      this.running.delete(id)
    }
  }

  close() {
    if (this.closed) return
    this.closed = true
    this.channel.removeEventListener('message', this.onMessage)
    this.channel.removeEventListener('close', this.onClose)
    this.channel.removeEventListener('error', this.onClose)
    for (const { finish } of this.pending.values()) finish(new Error('Connection closed'))
    for (const controller of this.running.values()) controller.abort()
    for (const id of this.incoming.keys()) this.drop(id)
    this.running.clear()
    if (this.channel.readyState !== 'closed') this.channel.close()
  }
}

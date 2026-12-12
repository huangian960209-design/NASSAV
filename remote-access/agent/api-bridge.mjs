const METHODS = new Set(['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE'])
const REQUEST_HEADERS = new Set(['accept', 'content-type', 'range', 'if-range'])
const RESPONSE_HEADERS = new Set([
  'content-type',
  'content-length',
  'content-range',
  'accept-ranges',
  'etag',
  'last-modified',
  'content-disposition',
])
export const MAX_BODY = 1024 * 1024
export const MAX_RESPONSE = 8 * 1024 * 1024

export function validateRequest(request) {
  if (
    !request ||
    !METHODS.has(request.method) ||
    typeof request.path !== 'string' ||
    request.path.length > 8192 ||
    !request.path.startsWith('/nassav/api/') ||
    /[\\\s#]/.test(request.path)
  )
    throw new Error('Invalid API request')
  const path = decodeURIComponent(request.path.split('?')[0])
  if (
    !/^\/nassav\/api\/[\w/.,@-]+$/.test(path) ||
    path.split('/').some((part) => part === '.' || part === '..') ||
    /%|\/\//.test(path)
  )
    throw new Error('Invalid API path')
  const headers = {}
  for (const [name, value] of Object.entries(request.headers || {})) {
    const lower = name.toLowerCase()
    if (
      !REQUEST_HEADERS.has(lower) ||
      typeof value !== 'string' ||
      /[\r\n]/.test(value) ||
      value.length > 2048
    )
      throw new Error('Forbidden request header')
    headers[lower] = value
  }
  if (request.bodyEncoding && request.bodyEncoding !== 'base64')
    throw new Error('Invalid body encoding')
  if (request.body != null) {
    if (typeof request.body !== 'string' || request.body.length > Math.ceil(MAX_BODY / 3) * 4)
      throw new Error('Request too large')
    if (
      request.bodyEncoding === 'base64' &&
      !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(request.body)
    )
      throw new Error('Invalid binary body')
    if (
      (request.bodyEncoding === 'base64'
        ? Buffer.from(request.body, 'base64').length
        : Buffer.byteLength(request.body)) > MAX_BODY
    )
      throw new Error('Request too large')
  }
  if (['GET', 'HEAD'].includes(request.method) && request.body)
    throw new Error('Unexpected request body')
  return { ...request, headers }
}

export class ApiBridge {
  constructor({ authority, backend = 'http://127.0.0.1:9790', fetcher = fetch }) {
    const url = new URL(backend)
    if (
      url.protocol !== 'http:' ||
      !['127.0.0.1', '[::1]', 'localhost'].includes(url.hostname) ||
      url.username ||
      url.password ||
      url.pathname !== '/' ||
      url.search ||
      url.hash
    )
      throw new Error('Backend must be a loopback HTTP origin')
    this.backend = url.origin
    this.authority = authority
    this.fetcher = fetcher
    this.sessions = new Map()
    this.deviceJars = new Map()
    this.streams = new Map()
  }

  close(session) {
    for (const [id, stream] of this.streams)
      if (stream.session === session) this.closeStream(session, id)
    const jar = this.sessions.get(session)
    if (jar) for (const controller of jar.active) controller.abort()
    this.sessions.delete(session)
  }

  revoke(device) {
    for (const [session, jar] of this.sessions) if (jar.device === device) this.close(session)
    this.deviceJars.get(device)?.cookies.clear()
    this.deviceJars.delete(device)
  }

  async request(session, input, signal) {
    for (const existing of this.sessions.keys()) {
      try {
        this.authority.requireSession(existing)
      } catch {
        this.close(existing)
      }
    }
    const identity = this.authority.requireSession(session)
    const request = validateRequest(input)
    let jar = this.sessions.get(session)
    if (!jar) {
      if (this.sessions.size >= 8) throw new Error('Session limit')
      let cookieState = this.deviceJars.get(identity.device)
      if (!cookieState) {
        if (this.deviceJars.size >= 16) throw new Error('Device limit')
        cookieState = { cookies: new Map(), boot: null }
        this.deviceJars.set(identity.device, cookieState)
      }
      jar = {
        device: identity.device,
        cookies: cookieState.cookies,
        cookieState,
        active: new Set(),
      }
      this.sessions.set(session, jar)
    }
    if (jar.active.size >= 8) throw new Error('Request limit')
    const controller = new AbortController()
    const abort = () => controller.abort()
    signal?.addEventListener('abort', abort, { once: true })
    if (signal?.aborted) controller.abort()
    const rawTimeout = Number(input.timeout)
    const timeoutMs =
      Number.isFinite(rawTimeout) && rawTimeout > 0
        ? Math.min(Math.max(rawTimeout, 1), 180000)
        : 30000
    const timer = setTimeout(abort, timeoutMs)
    jar.active.add(controller)
    let streaming = false
    const cleanup = () => {
      controller.abort()
      clearTimeout(timer)
      signal?.removeEventListener('abort', abort)
      jar.active.delete(controller)
    }
    const headers = () => ({
      cookie: [...jar.cookies].map(([key, value]) => `${key}=${value}`).join('; '),
      origin: this.backend,
      referer: this.backend + '/',
      ...(jar.cookies.has('csrftoken') ? { 'X-CSRFToken': jar.cookies.get('csrftoken') } : {}),
    })
    const remember = (response) => {
      for (const cookie of response.headers.getSetCookie()) {
        const pair = cookie.split(';')[0]
        const index = pair.indexOf('=')
        const name = pair.slice(0, index)
        if (['sessionid', 'csrftoken'].includes(name)) {
          const value = pair.slice(index + 1)
          if (!value || /(?:^|;)\s*max-age=0(?:;|$)/i.test(cookie)) jar.cookies.delete(name)
          else jar.cookies.set(name, value)
        }
      }
    }
    try {
      // Tabs/iframes belonging to the same device share its login; never another device's.
      const cookieState = jar.cookieState || jar
      if (!cookieState.boot) {
        const bootController = new AbortController()
        const bootTimer = setTimeout(() => bootController.abort(), 15000)
        cookieState.boot = this.fetcher(this.backend + '/nassav/api/auth/session', {
          headers: headers(),
          redirect: 'error',
          signal: bootController.signal,
        })
          .then(async (response) => {
            remember(response)
            await response.body?.cancel()
          })
          .catch((error) => {
            cookieState.boot = null
            throw error
          })
          .finally(() => {
            clearTimeout(bootTimer)
          })
      }
      await cookieState.boot
      this.authority.requireSession(session)
      const response = await this.fetcher(this.backend + request.path, {
        method: request.method,
        headers: { ...request.headers, ...headers() },
        body: ['GET', 'HEAD'].includes(request.method)
          ? undefined
          : request.bodyEncoding === 'base64'
            ? Buffer.from(request.body, 'base64')
            : request.body,
        redirect: 'error',
        signal: controller.signal,
      })
      remember(response)
      if (input.stream === true && request.method === 'GET' && response.body) {
        if (this.streams.size >= 8) throw new Error('Stream limit')
        const id = crypto.randomUUID()
        const stream = {
          session,
          reader: response.body.getReader(),
          cleanup,
          controller,
          idle: null,
          reading: false,
        }
        this.streams.set(id, stream)
        stream.idle = setTimeout(() => this.closeStream(session, id), 45000)
        streaming = true
        clearTimeout(timer)
        signal?.removeEventListener('abort', abort)
        return {
          status: response.status,
          statusText: response.statusText,
          headers: Object.fromEntries(
            [...response.headers].filter(([name]) => RESPONSE_HEADERS.has(name))
          ),
          body: '',
          stream: id,
        }
      }
      const chunks = []
      let size = 0
      if (response.body) {
        for await (const chunk of response.body) {
          size += chunk.length
          if (size > MAX_RESPONSE) throw new Error('API response too large; use media transport')
          this.authority.requireSession(session)
          chunks.push(chunk)
        }
      }
      this.authority.requireSession(session)
      return {
        status: response.status,
        statusText: response.statusText,
        headers: Object.fromEntries(
          [...response.headers].filter(([name]) => RESPONSE_HEADERS.has(name))
        ),
        body: Buffer.concat(chunks).toString('base64'),
      }
    } finally {
      if (!streaming) cleanup()
    }
  }

  closeStream(session, id) {
    const stream = this.streams.get(id)
    if (!stream || stream.session !== session) return
    this.streams.delete(id)
    clearTimeout(stream.idle)
    stream.cleanup()
    void stream.reader.cancel().catch(() => {})
  }

  async readStream(session, id, signal) {
    this.authority.requireSession(session)
    const stream = this.streams.get(id)
    if (!stream || stream.session !== session || stream.reading)
      throw new Error('Stream unavailable')
    stream.reading = true
    clearTimeout(stream.idle)
    const abort = () => this.closeStream(session, id)
    signal?.addEventListener('abort', abort, { once: true })
    if (signal?.aborted) abort()
    const timer = setTimeout(abort, 30000)
    try {
      const chunks = []
      let size = 0
      let done = false
      while (size < 256 * 1024) {
        const part = await stream.reader.read()
        done = part.done
        if (done) break
        size += part.value.length
        if (size > 2 * 1024 * 1024) throw new Error('Stream chunk limit')
        chunks.push(part.value)
      }
      this.authority.requireSession(session)
      if (signal?.aborted || stream.controller.signal.aborted) throw new Error('Stream cancelled')
      if (done) this.closeStream(session, id)
      else stream.idle = setTimeout(abort, 45000)
      return { body: Buffer.concat(chunks).toString('base64'), done }
    } catch (error) {
      this.closeStream(session, id)
      throw error
    } finally {
      clearTimeout(timer)
      stream.reading = false
      signal?.removeEventListener('abort', abort)
    }
  }
}

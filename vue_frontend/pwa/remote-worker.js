const MEDIA_CHUNK = 2 * 1024 * 1024

export function requestedRange(header, size) {
  if (!header) return { start: 0, end: size - 1, partial: false }
  const match = header.match(/^bytes=(\d*)-(\d*)$/)
  if (!match || (!match[1] && !match[2])) throw new Error('Invalid Range')
  const start = match[1] ? Number(match[1]) : Math.max(0, size - Number(match[2]))
  const end = match[1] && match[2] ? Math.min(Number(match[2]), size - 1) : size - 1
  if (![start, end].every(Number.isSafeInteger) || start < 0 || start > end || start >= size)
    throw new Error('Unsatisfiable Range')
  return { start, end, partial: true }
}

function bodyBytes(value) {
  return Uint8Array.from(atob(value), (c) => c.charCodeAt(0))
}

async function requestBytes(request) {
  const reader = request.body?.getReader()
  if (!reader) return new Uint8Array()
  const chunks = []
  let size = 0
  try {
    while (true) {
      const part = await reader.read()
      if (part.done) break
      size += part.value.length
      if (size > 1024 * 1024) {
        await reader.cancel()
        return null
      }
      chunks.push(part.value)
    }
  } finally {
    reader.releaseLock()
  }
  const bytes = new Uint8Array(size)
  let offset = 0
  for (const chunk of chunks) {
    bytes.set(chunk, offset)
    offset += chunk.length
  }
  return bytes
}

export async function proxyRemoteRequest(request, send) {
  const url = new URL(request.url)
  const headers = {}
  for (const name of ['accept', 'content-type', 'range', 'if-range'])
    if (request.headers.has(name)) headers[name] = request.headers.get(name)
  const input = { path: url.pathname + url.search, method: request.method, headers, timeout: 30000 }
  if (!['GET', 'HEAD'].includes(request.method)) {
    const bytes = await requestBytes(request)
    if (!bytes) return new Response('Remote upload too large', { status: 413 })
    let binary = ''
    for (let offset = 0; offset < bytes.length; offset += 8192)
      binary += String.fromCharCode(...bytes.subarray(offset, offset + 8192))
    input.body = btoa(binary)
    input.bodyEncoding = 'base64'
  }
  // Preserve native <video src> playback and seeking through bounded HTTP Range chunks.
  // This does not transcode unsupported codecs or cache private content.
  const media =
    request.method === 'GET' && /\/(?:downloads\/[^/]+|xvideos\/\d+)\/stream$/.test(url.pathname)
  if (!media) {
    if (request.method === 'GET' && /^\/nassav\/api\/photos\/[\w-]+\/image$/.test(url.pathname))
      input.stream = true
    const result = await send(input, request.signal)
    if (result.stream) {
      const controller = new AbortController()
      const cancel = () => {
        controller.abort()
        request.signal.removeEventListener('abort', cancel)
        void send({ kind: 'body-close', stream: result.stream }).catch(() => {})
      }
      request.signal.addEventListener('abort', cancel, { once: true })
      if (request.signal.aborted) cancel()
      const body = new ReadableStream(
        {
          async pull(output) {
            try {
              const part = await send(
                { kind: 'body-read', stream: result.stream },
                controller.signal
              )
              const bytes = bodyBytes(part.body)
              if (bytes.length) output.enqueue(bytes)
              if (part.done) {
                request.signal.removeEventListener('abort', cancel)
                output.close()
              }
            } catch (error) {
              cancel()
              output.error(error)
            }
          },
          cancel,
        },
        { highWaterMark: 0 }
      )
      return new Response(body, {
        status: result.status,
        headers: { ...result.headers, 'Cache-Control': 'no-store' },
      })
    }
    return new Response(
      [204, 205, 304].includes(result.status) || request.method === 'HEAD'
        ? null
        : bodyBytes(result.body),
      {
        status: result.status,
        statusText: result.statusText,
        headers: { ...result.headers, 'Cache-Control': 'no-store' },
      }
    )
  }
  const metadataHeaders = { ...headers, range: 'bytes=0-0' }
  delete metadataHeaders['if-range']
  const meta = await send({ ...input, headers: metadataHeaders }, request.signal)
  if (meta.status !== 206)
    return new Response(bodyBytes(meta.body), {
      status: meta.status,
      headers: { ...meta.headers, 'Cache-Control': 'no-store' },
    })
  const size = Number(meta.headers['content-range']?.match(/^bytes 0-0\/(\d+)$/)?.[1])
  if (!Number.isSafeInteger(size) || size < 1) throw new Error('Invalid remote media size')
  let range
  const validator = headers['if-range']
  const matches =
    !validator ||
    validator === meta.headers.etag ||
    (meta.headers['last-modified'] &&
      Date.parse(validator) >= Date.parse(meta.headers['last-modified']))
  try {
    range = requestedRange(matches ? headers.range : null, size)
  } catch {
    return new Response(null, {
      status: 416,
      headers: { 'Content-Range': `bytes */${size}`, 'Cache-Control': 'no-store' },
    })
  }
  const controller = new AbortController()
  const chunkHeaders = { ...headers }
  delete chunkHeaders['if-range']
  if (meta.headers.etag || meta.headers['last-modified'])
    chunkHeaders['if-range'] = meta.headers.etag || meta.headers['last-modified']
  const abort = () => controller.abort()
  request.signal.addEventListener('abort', abort, { once: true })
  let position = range.start
  const cleanup = () => {
    request.signal.removeEventListener('abort', abort)
    controller.abort()
  }
  const body = new ReadableStream(
    {
      async pull(stream) {
        if (position > range.end) {
          cleanup()
          stream.close()
          return
        }
        try {
          const end = Math.min(position + MEDIA_CHUNK - 1, range.end)
          const result = await send(
            { ...input, headers: { ...chunkHeaders, range: `bytes=${position}-${end}` } },
            controller.signal
          )
          const bytes = bodyBytes(result.body)
          if (
            result.status !== 206 ||
            result.headers['content-range'] !== `bytes ${position}-${end}/${size}` ||
            bytes.length !== end - position + 1
          )
            throw new Error('Invalid remote media chunk')
          position = end + 1
          stream.enqueue(bytes)
        } catch (error) {
          cleanup()
          stream.error(error)
        }
      },
      cancel: cleanup,
    },
    { highWaterMark: 0 }
  )
  const responseHeaders = new Headers(meta.headers)
  responseHeaders.set('Content-Length', String(range.end - range.start + 1))
  responseHeaders.set('Cache-Control', 'no-store')
  if (range.partial)
    responseHeaders.set('Content-Range', `bytes ${range.start}-${range.end}/${size}`)
  else responseHeaders.delete('Content-Range')
  return new Response(body, { status: range.partial ? 206 : 200, headers: responseHeaders })
}

async function hasRemoteProfile() {
  return new Promise((resolve, reject) => {
    let missing = false
    const opening = indexedDB.open('nassav-remote', 1)
    opening.onupgradeneeded = () => {
      missing = true
      opening.transaction.abort()
    }
    opening.onerror = () =>
      missing ? resolve(false) : reject(new Error('Remote storage unavailable'))
    opening.onblocked = () => reject(new Error('Remote storage blocked'))
    opening.onsuccess = () => {
      const db = opening.result
      if (!db.objectStoreNames.contains('settings')) {
        db.close()
        reject(new Error('Invalid remote storage'))
        return
      }
      const tx = db.transaction('settings', 'readonly')
      const request = tx.objectStore('settings').get('profile')
      tx.oncomplete = () => {
        db.close()
        resolve(Boolean(request.result))
      }
      tx.onerror = tx.onabort = () => {
        db.close()
        reject(new Error('Remote storage unavailable'))
      }
    }
  })
}

export async function remoteLibraryFetch(event) {
  try {
    if (!(await hasRemoteProfile())) return fetch(event.request)
    const client = await self.clients.get(event.clientId)
    if (!client) return new Response('Open the library connection page first', { status: 503 })
    return await proxyRemoteRequest(
      event.request,
      (request, signal) =>
        new Promise((resolve, reject) => {
          const channel = new MessageChannel()
          const finish = (error, value) => {
            clearTimeout(timer)
            signal?.removeEventListener('abort', cancel)
            channel.port1.close()
            error ? reject(error) : resolve(value)
          }
          const cancel = () => {
            channel.port1.postMessage({ cancel: true })
            finish(new Error('Remote request cancelled'))
          }
          const timer = setTimeout(cancel, 45000)
          signal?.addEventListener('abort', cancel, { once: true })
          channel.port1.onmessage = (message) =>
            message.data.error
              ? finish(new Error('Remote request failed'))
              : finish(null, message.data.result)
          channel.port1.onmessageerror = () => finish(new Error('Invalid remote response'))
          client.postMessage({ type: 'nassav:remote:request', request }, [channel.port2])
          if (signal?.aborted) cancel()
        })
    )
  } catch {
    // Fail closed. No request or media ever falls through to the public cloud origin.
    return new Response('Remote library connection unavailable', {
      status: 503,
      headers: { 'Cache-Control': 'no-store' },
    })
  }
}

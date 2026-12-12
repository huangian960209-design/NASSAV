import assert from 'node:assert/strict'
import { test } from 'node:test'
import axios from 'axios'
import { createWebRtcAdapter } from '../src/transport/webrtc-adapter.js'
import { createApiTransport } from '../src/transport/api-transport.js'
import { proxyRemoteRequest, requestedRange, remoteLibraryFetch } from '../pwa/remote-worker.js'

test('WebRTC adapter preserves serialization, parameters, binary types and error status', async () => {
  const requests = []
  const adapter = createWebRtcAdapter(async () => ({
    request: async (request) => {
      requests.push(request)
      return {
        status: request.path.includes('deny') ? 401 : 200,
        statusText: 'OK',
        headers: { 'content-type': 'application/json' },
        body: btoa('{"value":1}'),
      }
    },
  }))
  const transport = createApiTransport()
  const client = transport.install(axios.create({ baseURL: '/nassav/api' }))
  transport.use(adapter)
  assert.deepEqual((await client.post('/test', { text: '漢字' }, { params: { q: 'a&b' } })).data, {
    value: 1,
  })
  assert.equal(requests[0].path, '/nassav/api/test?q=a%26b')
  assert.equal(requests[0].body, '{"text":"漢字"}')
  await assert.rejects(client.get('/deny'), (error) => error.response.status === 401)
  const blob = (await client.get('/cover', { responseType: 'blob' })).data
  assert.equal(await blob.text(), '{"value":1}')
  await assert.rejects(client.get('https://example.test/leak'))
  assert.equal(requests.length, 3)
})

test('WebRTC timeout and cancellation settle even if connection setup does not resolve', async () => {
  const client = axios.create({ adapter: createWebRtcAdapter(() => new Promise(() => {})).request })
  await assert.rejects(
    client.get('/nassav/api/test', { timeout: 20 }),
    (error) => error.code === 'ECONNABORTED'
  )
  const cancel = new AbortController()
  const pending = client.get('/nassav/api/test', { signal: cancel.signal })
  cancel.abort()
  await assert.rejects(pending, axios.isCancel)
})

test('native media proxy streams bounded ranges, preserves seek and cancels unread chunks', async () => {
  const bytes = Buffer.alloc(5 * 1024 * 1024, 7)
  const requests = []
  const send = async (request) => {
    requests.push(request)
    const [start, end] = request.headers.range.slice(6).split('-').map(Number)
    const part = bytes.subarray(start, end + 1)
    assert.ok(part.length <= 2 * 1024 * 1024)
    return {
      status: 206,
      headers: {
        'content-type': 'video/mp4',
        'content-range': `bytes ${start}-${end}/${bytes.length}`,
        'content-length': String(part.length),
      },
      body: part.toString('base64'),
    }
  }
  const response = await proxyRemoteRequest(
    new Request('https://app.test/nassav/api/downloads/A-1/stream', {
      headers: { Range: 'bytes=100-4500000' },
    }),
    send
  )
  assert.equal(response.status, 206)
  assert.equal(response.headers.get('content-range'), `bytes 100-4500000/${bytes.length}`)
  assert.equal(response.headers.get('cache-control'), 'no-store')
  assert.equal((await response.arrayBuffer()).byteLength, 4499901)
  assert.equal(requests.length, 4)
  const unread = await proxyRemoteRequest(
    new Request('https://app.test/nassav/api/xvideos/1/stream'),
    send
  )
  const reader = unread.body.getReader()
  await reader.read()
  const before = requests.length
  await reader.cancel()
  await new Promise((resolve) => setImmediate(resolve))
  assert.equal(requests.length, before)
  assert.equal(unread.status, 200)
  assert.deepEqual(requestedRange('bytes=-10', 100), { start: 90, end: 99, partial: true })
  assert.throws(() => requestedRange('bytes=100-', 100))
  assert.throws(() => requestedRange('bytes=0-1,10-20', 100))
  const replaced = await proxyRemoteRequest(
    new Request('https://app.test/nassav/api/downloads/A-1/stream', {
      headers: { Range: 'bytes=100-200', 'If-Range': '"old-version"' },
    }),
    send
  )
  assert.equal(replaced.status, 200)
  assert.equal(replaced.headers.get('content-range'), null)
  assert.equal(requests.at(-1).headers['if-range'], undefined)
  await replaced.body.cancel()
})

test('photo response is pulled on demand and cancelled; binary uploads preserve bytes', async () => {
  const operations = []
  const send = async (input) => {
    operations.push(input)
    if (input.stream === true)
      return { status: 200, headers: { 'content-type': 'image/jpeg' }, stream: 'test-stream' }
    if (input.kind === 'body-read') return { body: btoa('chunk'), done: false }
    return { status: 200, headers: {}, body: btoa('{}') }
  }
  const response = await proxyRemoteRequest(
    new Request('https://app.test/nassav/api/photos/abc/image'),
    send
  )
  assert.equal(operations.length, 1)
  const reader = response.body.getReader()
  assert.equal(new TextDecoder().decode((await reader.read()).value), 'chunk')
  await reader.cancel()
  assert.equal(operations.at(-1).kind, 'body-close')
  const bytes = Uint8Array.from([0, 255, 128])
  await proxyRemoteRequest(
    new Request('https://app.test/nassav/api/photos', { method: 'POST', body: bytes }),
    send
  )
  assert.equal(operations.at(-1).bodyEncoding, 'base64')
  assert.deepEqual([...Buffer.from(operations.at(-1).body, 'base64')], [...bytes])
})

test('service worker never falls back to public HTTP if remote storage cannot be read', async () => {
  const original = { indexedDB: globalThis.indexedDB, fetch: globalThis.fetch }
  let fetches = 0
  globalThis.indexedDB = {
    open() {
      const request = {}
      setImmediate(() => request.onerror())
      return request
    },
  }
  globalThis.fetch = async () => {
    fetches++
    return new Response('leaked')
  }
  try {
    const response = await remoteLibraryFetch({
      request: new Request('https://app.test/nassav/api/resources'),
    })
    assert.equal(response.status, 503)
    assert.equal(fetches, 0)
  } finally {
    globalThis.fetch = original.fetch
    if (original.indexedDB === undefined) delete globalThis.indexedDB
    else globalThis.indexedDB = original.indexedDB
  }
})

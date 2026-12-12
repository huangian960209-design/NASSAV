import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createServer } from 'node:http'
import axios from 'axios'
import { apiTransport, createApiTransport } from '../src/transport/api-transport.js'

const raw = (config, data, status = 200) => ({ config, data, status, statusText: '', headers: {} })

test('HTTP retains Axios serialization, binary responses, errors, timeout and cancellation', async () => {
  const server = createServer((request, response) => {
    if (request.url === '/slow') return
    if (request.url === '/denied') {
      response.writeHead(401, { 'Content-Type': 'application/json' })
      response.end('{"code":401}')
    } else if (request.url === '/binary') {
      response.end(Buffer.from([0, 255, 1]))
    } else {
      let body = ''
      request.on('data', (chunk) => {
        body += chunk
      })
      request.on('end', () => {
        response.setHeader('Content-Type', 'application/json')
        response.end(JSON.stringify({ url: request.url, body }))
      })
    }
  })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  try {
    const transport = createApiTransport()
    const client = transport.install(
      axios.create({
        baseURL: `http://127.0.0.1:${server.address().port}`,
        proxy: false,
      })
    )
    transport.install(client) // Re-installation must not recursively wrap the adapter.
    const result = await client.post('/echo', { title: '測試' }, { params: { q: 'a&b' } })
    assert.equal(result.data.url, '/echo?q=a%26b')
    assert.deepEqual(JSON.parse(result.data.body), { title: '測試' })
    assert.deepEqual(
      [...(await client.get('/binary', { responseType: 'arraybuffer' })).data],
      [0, 255, 1]
    )
    await assert.rejects(client.get('/denied'), (error) => error.response.status === 401)
    await assert.rejects(
      client.get('/slow', { timeout: 30 }),
      (error) => error.code === 'ECONNABORTED'
    )
    const abort = new AbortController()
    const pending = client.get('/slow', { signal: abort.signal })
    abort.abort()
    await assert.rejects(pending, axios.isCancel)
  } finally {
    server.closeAllConnections()
    await new Promise((resolve) => server.close(resolve))
  }
})

test('switching only routes new requests; errors never fall back or replay mutations', async () => {
  const transport = createApiTransport()
  let httpCalls = 0
  let finish
  const client = transport.install(
    axios.create({
      adapter: async (config) => {
        httpCalls++
        return raw(config, 'local')
      },
    })
  )
  transport.use({
    name: 'test-peer',
    request: (config) =>
      new Promise((resolve) => {
        finish = () => resolve(raw(config, 'peer'))
      }),
  })
  const pending = client.post('/mutation', { saved: true })
  await new Promise((resolve) => setImmediate(resolve))
  transport.useHttp()
  assert.equal((await client.get('/next')).data, 'local')
  finish()
  assert.equal((await pending).data, 'peer')
  transport.use({
    name: 'offline-peer',
    request() {
      throw new Error('disconnected')
    },
  })
  await assert.rejects(client.post('/mutation'), /disconnected/)
  assert.equal(httpCalls, 1)
  assert.equal(transport.name, 'offline-peer')
  assert.throws(() => transport.use({ name: 'http', request() {} }), TypeError)
  assert.equal(transport.name, 'offline-peer')
})

test('custom adapter receives Axios config, transforms responses and validates HTTP status', async () => {
  const transport = createApiTransport()
  const client = transport.install(axios.create({ baseURL: '/nassav/api', timeout: 123 }))
  const signal = new AbortController().signal
  transport.use({
    name: 'test-peer',
    request(config) {
      assert.equal(this.name, 'test-peer')
      assert.equal(config.baseURL, '/nassav/api')
      assert.equal(config.timeout, 123)
      assert.equal(config.signal, signal)
      assert.deepEqual(JSON.parse(config.data), { value: 1 })
      return raw(config, '{"message":"denied"}', 403)
    },
  })
  await assert.rejects(client.post('/test', { value: 1 }, { signal }), (error) => {
    assert.equal(error.response.status, 403)
    assert.deepEqual(error.response.data, { message: 'denied' })
    return true
  })
  const response = await client.post('/test', { value: 1 }, { signal, validateStatus: () => true })
  assert.deepEqual(response.data, { message: 'denied' })
})

test('existing API callers preserve envelopes, auth errors, blobs, timeouts and URL helpers', async () => {
  const old = axios.defaults.adapter
  const calls = []
  const blob = new Blob(['cover'])
  axios.defaults.adapter = async (config) => {
    calls.push(config)
    return raw(config, { code: 0, data: { local: true } })
  }
  const { authApi, settingsApi, resourceApi, recommendationApi, onUnauthorized } =
    await import('../src/api/index.js')
  axios.defaults.adapter = old
  let unauthorized = 0
  const stop = onUnauthorized(() => unauthorized++)
  try {
    assert.deepEqual((await settingsApi.get()).data, { local: true })
    apiTransport.use({
      name: 'test-peer',
      request(config) {
        calls.push(config)
        if (config.url === '/setting' || config.url === '/auth/login')
          return raw(config, { code: 401, message: 'login required', data: null }, 401)
        if (config.responseType === 'blob') return raw(config, blob)
        return raw(config, { code: 200, data: [1], pagination: { total: 1 } })
      },
    })
    await assert.rejects(
      settingsApi.get(),
      (error) => error.httpStatus === 401 && error.code === 401
    )
    assert.equal(unauthorized, 1)
    await assert.rejects(authApi.login('user', 'test-only'))
    assert.equal(unauthorized, 1)
    const result = await recommendationApi.getList({ page: 2 })
    assert.deepEqual(result.pagination, { total: 1 })
    assert.equal(calls.at(-1).timeout, 120000)
    assert.deepEqual(calls.at(-1).params, { page: 2 })
    assert.equal(await resourceApi.fetchCoverBlob('A-1'), blob)
    assert.equal(
      resourceApi.getCoverUrl('A&1', 'small'),
      '/nassav/api/resource/cover?avid=A%261&size=small'
    )
    assert.ok(calls.every((config) => config.withCredentials && config.withXSRFToken))
    assert.ok(
      calls.every(
        (config) => config.xsrfCookieName === 'csrftoken' && config.xsrfHeaderName === 'X-CSRFToken'
      )
    )
    apiTransport.useHttp()
    assert.deepEqual((await settingsApi.get()).data, { local: true })
  } finally {
    stop()
    apiTransport.useHttp()
    axios.defaults.adapter = old
  }
})

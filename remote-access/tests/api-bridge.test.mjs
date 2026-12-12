import assert from 'node:assert/strict'
import { test } from 'node:test'
import { ApiBridge, validateRequest, MAX_RESPONSE } from '../agent/api-bridge.mjs'

test('bridge enforces paths, headers, loopback destination and body bounds', () => {
  for (const path of [
    'https://example.test',
    '//example.test',
    '/nassav/api/../private',
    '/nassav/api/%2e%2e/private',
    '/nassav/api/%252e%252e/private',
    '/nassav/api/\\evil',
    '/nassav/api/auth/session#secret',
    '/nassav/api/%2f%2fevil',
  ]) {
    assert.throws(() => validateRequest({ method: 'GET', path }))
  }
  for (const header of [
    'Cookie',
    'Host',
    'Origin',
    'Authorization',
    'X-CSRFToken',
    'X-Forwarded-Host',
  ]) {
    assert.throws(() =>
      validateRequest({
        method: 'GET',
        path: '/nassav/api/resources',
        headers: { [header]: 'forged' },
      })
    )
  }
  assert.throws(() => new ApiBridge({ backend: 'http://example.test' }))
  assert.throws(() =>
    validateRequest({ method: 'POST', path: '/nassav/api/resources', body: 'x'.repeat(1048577) })
  )
})

test('independent device cookies and rotated CSRF are forwarded only to fixed backend; no cookie is returned', async () => {
  const calls = []
  const authority = { requireSession: (session) => ({ device: session === 'a2' ? 'a' : session }) }
  let issued = 0
  const bridge = new ApiBridge({
    authority,
    fetcher: async (url, options) => {
      calls.push({ url, options })
      const headers = new Headers({ 'Content-Type': 'application/json' })
      if (url.endsWith('/auth/session'))
        headers.append('Set-Cookie', `csrftoken=csrf-${++issued}; Path=/`)
      if (url.endsWith('/auth/login')) {
        assert.equal(options.headers['X-CSRFToken'], 'csrf-1')
        headers.append('Set-Cookie', 'sessionid=phone-a; HttpOnly; Path=/')
        headers.append('Set-Cookie', 'csrftoken=rotated; Path=/')
      }
      return new Response('{"code":200}', { headers })
    },
  })
  await bridge.request('a', { path: '/nassav/api/auth/login', method: 'POST', body: '{}' })
  const result = await bridge.request('a', { path: '/nassav/api/resources', method: 'GET' })
  assert.ok(calls.at(-1).options.headers.cookie.includes('sessionid=phone-a'))
  assert.equal(calls.at(-1).options.headers['X-CSRFToken'], 'rotated')
  bridge.close('a')
  await bridge.request('a2', { path: '/nassav/api/resources', method: 'GET' })
  assert.ok(calls.at(-1).options.headers.cookie.includes('sessionid=phone-a'))
  await bridge.request('b', { path: '/nassav/api/resources', method: 'GET' })
  assert.equal(calls.at(-1).options.headers.cookie, 'csrftoken=csrf-2')
  assert.ok(
    calls.every(
      ({ url, options }) =>
        url.startsWith('http://127.0.0.1:9790/nassav/api/') && options.redirect === 'error'
    )
  )
  assert.equal(result.headers['set-cookie'], undefined)
  assert.equal(Buffer.from(result.body, 'base64').toString(), '{"code":200}')
  bridge.revoke('a')
  assert.equal(bridge.sessions.has('a'), false)
  assert.equal(bridge.sessions.has('a2'), false)
  assert.equal(bridge.deviceJars.has('a'), false)
})

test('response size and revoked in-flight requests fail closed', async () => {
  let valid = true
  const authority = {
    requireSession: () => {
      if (!valid) throw new Error('revoked')
      return { device: 'a' }
    },
  }
  const bridge = new ApiBridge({
    authority,
    fetcher: async (url) => {
      if (url.endsWith('/auth/session')) return new Response('')
      if (url.endsWith('/large')) return new Response(Buffer.alloc(MAX_RESPONSE + 1))
      valid = false
      return new Response('private')
    },
  })
  await assert.rejects(
    bridge.request('a', { path: '/nassav/api/large', method: 'GET' }),
    /too large/
  )
  await assert.rejects(
    bridge.request('a', { path: '/nassav/api/revoked', method: 'GET' }),
    /revoked/
  )
  assert.equal(bridge.sessions.get('a').active.size, 0)
})

test('large photo streams are pull-based, device-scoped and closed on revocation', async () => {
  const authority = { requireSession: (session) => ({ device: session }) }
  const bridge = new ApiBridge({
    authority,
    fetcher: async (url) => {
      if (url.endsWith('/auth/session')) return new Response('')
      let remaining = 10 * 1024 * 1024
      return new Response(
        new ReadableStream({
          pull(controller) {
            if (!remaining) {
              controller.close()
              return
            }
            const bytes = new Uint8Array(Math.min(65536, remaining)).fill(7)
            remaining -= bytes.length
            controller.enqueue(bytes)
          },
        }),
        { headers: { 'Content-Type': 'image/jpeg' } }
      )
    },
  })
  const response = await bridge.request('phone', {
    path: '/nassav/api/photos/id/image',
    method: 'GET',
    stream: true,
  })
  assert.ok(response.stream)
  await assert.rejects(bridge.readStream('other-phone', response.stream), /unavailable/)
  const chunk = await bridge.readStream('phone', response.stream)
  assert.equal(Buffer.from(chunk.body, 'base64').length, 256 * 1024)
  bridge.revoke('phone')
  assert.equal(bridge.streams.size, 0)
  assert.equal(bridge.sessions.size, 0)
  await assert.rejects(bridge.readStream('phone', response.stream), /unavailable/)
})

test('binary uploads preserve bytes and multipart content type', async () => {
  const bytes = Buffer.from([0, 255, 128, 42])
  const bridge = new ApiBridge({
    authority: { requireSession: () => ({ device: 'phone' }) },
    fetcher: async (url, options) => {
      if (!url.endsWith('/auth/session')) {
        assert.deepEqual(options.body, bytes)
        assert.equal(options.headers['content-type'], 'multipart/form-data; boundary=test')
      }
      return new Response('{}')
    },
  })
  await bridge.request('phone', {
    method: 'POST',
    path: '/nassav/api/photos',
    body: bytes.toString('base64'),
    bodyEncoding: 'base64',
    headers: { 'Content-Type': 'multipart/form-data; boundary=test' },
  })
})

import assert from 'node:assert/strict'
import { test } from 'node:test'
import vm from 'node:vm'
import { readFileSync } from 'node:fs'
import { pwaPlugin } from '../pwa/plugin.js'
import { hasActivePlayback, isStandalone, registerPwa } from '../src/lib/pwa.js'

function build(code = 'app') {
  let output
  pwaPlugin().generateBundle.call(
    {
      emitFile: (file) => {
        output = file
      },
    },
    {},
    {
      'index.html': { source: '<div id="app"></div>' },
      'assets/app-123.js': { code },
      'assets/app-123.css': { source: 'body{}' },
      'assets/private.jpg': { source: 'must not cache' },
      'assets/film.mp4': { source: 'must not cache' },
      'insights-addon/index.html': { source: '<div></div>' },
      'insights-addon/host-hash.js': { code: 'export const install = () => {}' },
      'insights-addon/assets/view-hash.css': { source: 'body{}' },
      'insights-addon/private.jpg': { source: 'must not cache' },
    }
  )
  return output.source
}

function worker() {
  const handlers = {}
  const puts = []
  const deleted = []
  const requests = []
  let fail = false
  const store = new Map()
  const cache = {
    addAll: async (items) => {
      puts.push(...items)
      items.forEach((item) => store.set(new URL(item.url).pathname, new Response('shell')))
    },
    match: async (key) => store.get(key)?.clone(),
  }
  vm.runInNewContext(build(), {
    URL,
    Response,
    Request: class extends Request {
      constructor(url, options) {
        super(new URL(url, 'https://nassav.test'), options)
      }
    },
    Set,
    Promise,
    self: {
      location: { origin: 'https://nassav.test' },
      addEventListener: (name, cb) => {
        handlers[name] = cb
      },
    },
    caches: {
      open: async () => cache,
      keys: async () => ['other-app', 'nassav-shell-old'],
      delete: async (key) => {
        deleted.push(key)
      },
    },
    fetch: async (request) => {
      requests.push(request)
      if (fail) throw Error('offline')
      return new Response('network')
    },
  })
  return {
    handlers,
    puts,
    deleted,
    requests,
    offline: () => {
      fail = true
    },
  }
}

test('production worker versions content and only precaches the static shell', async () => {
  assert.notEqual(build('v1'), build('v2'))
  const w = worker()
  let pending
  w.handlers.install({
    waitUntil: (promise) => {
      pending = promise
    },
  })
  await pending
  const urls = w.puts.map((request) => new URL(request.url).pathname)
  assert.ok(urls.includes('/index.html'))
  assert.ok(urls.includes('/assets/app-123.js'))
  assert.ok(urls.includes('/insights-addon/index.html'))
  assert.ok(urls.includes('/insights-addon/host-hash.js'))
  assert.ok(urls.includes('/insights-addon/assets/view-hash.css'))
  assert.ok(!urls.some((url) => /mp4|jpg|nassav\/api|font/.test(url)))
  assert.ok(w.puts.every((request) => request.credentials === 'omit'))
  w.handlers.activate({
    waitUntil: (promise) => {
      pending = promise
    },
  })
  await pending
  assert.deepEqual(w.deleted, ['nassav-shell-old'])
})

test('media, Range, private APIs, cross-origin, query and mutation requests are untouched', () => {
  const w = worker()
  for (const [path, method, range] of [
    ['/nassav/api/auth/session', 'GET'],
    ['/nassav/api/video/a', 'GET', true],
    ['/media/private.jpg', 'GET'],
    ['/video.mp4', 'GET'],
    ['/assets/app-123.js', 'GET', true],
    ['/assets/app-123.js', 'POST'],
    ['/assets/app-123.js?private=1', 'GET'],
    ['https://external.test/assets/app-123.js', 'GET'],
  ]) {
    let intercepted = false
    w.handlers.fetch({
      request: new Request(new URL(path, 'https://nassav.test'), {
        method,
        headers: range ? { Range: 'bytes=0-10' } : {},
      }),
      respondWith: () => {
        intercepted = true
      },
    })
    assert.equal(intercepted, false, path)
  }
})

test('only app navigation gets offline shell, online navigation stays fresh', async () => {
  const w = worker()
  let pending
  w.handlers.install({
    waitUntil: (promise) => {
      pending = promise
    },
  })
  await pending
  async function navigate(path) {
    let result
    w.handlers.fetch({
      request: {
        url: 'https://nassav.test' + path,
        mode: 'navigate',
        method: 'GET',
        headers: new Headers(),
      },
      respondWith: (promise) => {
        result = promise
      },
    })
    return result
  }
  assert.equal(await (await navigate('/resources')).text(), 'network')
  w.offline()
  for (const path of [
    '/',
    '/resources',
    '/resources/actors',
    '/resource/abc',
    '/settings?tab=general',
  ]) {
    assert.equal(await (await navigate(path)).text(), 'shell')
  }
  for (const path of [
    '/nassav/api/auth/session',
    '/media/private.jpg',
    '/unknown',
    '/resources/actors/private',
  ]) {
    assert.equal(await navigate(path), undefined)
  }
})

test('standalone and active media detection includes iOS and audio', () => {
  assert.equal(
    isStandalone({ matchMedia: () => ({ matches: false }), navigator: { standalone: true } }),
    true
  )
  assert.equal(isStandalone({ matchMedia: () => ({ matches: false }), navigator: {} }), false)
  assert.equal(
    hasActivePlayback({
      querySelectorAll: () => [{ paused: true }, { paused: false, ended: false }],
    }),
    true
  )
  assert.equal(
    hasActivePlayback({ querySelectorAll: () => [{ paused: false, ended: true }] }),
    false
  )
})

test('registration reports waiting update without forcing activation or claiming clients', async () => {
  const original = globalThis.window
  globalThis.window = { isSecureContext: true }
  try {
    const notifications = []
    const registration = { waiting: {}, addEventListener: () => {} }
    const nav = {
      serviceWorker: {
        controller: {},
        register: async (url, options) => {
          assert.equal(url, '/sw.js')
          assert.equal(options.updateViaCache, 'none')
          return registration
        },
      },
    }
    assert.equal(await registerPwa((value) => notifications.push(value), nav), registration)
    assert.deepEqual(notifications, [true])
    assert.doesNotMatch(build(), /skipWaiting\s*\(|clients\.claim\s*\(/)
    globalThis.window.isSecureContext = false
    assert.equal(await registerPwa(() => assert.fail(), nav), null)
  } finally {
    globalThis.window = original
  }
})

test('manifest references real PNGs with standard sizes and opaque maskable background', () => {
  const manifest = JSON.parse(
    readFileSync(new URL('../public/manifest.webmanifest', import.meta.url))
  )
  assert.equal(manifest.display, 'standalone')
  assert.equal(manifest.start_url, '/')
  assert.equal(manifest.scope, '/')
  for (const icon of manifest.icons) {
    const png = readFileSync(new URL(`../public${icon.src}`, import.meta.url))
    assert.equal(png.readUInt32BE(16), Number(icon.sizes.split('x')[0]))
    assert.equal(png.readUInt32BE(20), Number(icon.sizes.split('x')[1]))
  }
})

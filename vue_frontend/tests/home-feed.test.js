import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createRequire } from 'node:module'
import { readdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import path from 'node:path'
import { fetchFeedPage, mergeResources, unfinished } from '../home-feed/state.js'
import { patchHomeFeed } from '../../desktop/scripts/home-feed-adapter.mjs'

test('feed merges duplicate works while retaining the existing object and action state', () => {
  const item = { avid: 'DEMO-1', rating: 1 }
  const merged = mergeResources([item], [{ avid: 'DEMO-1', rating: 4 }, { avid: 'DEMO-2' }])
  assert.equal(merged.length, 2)
  assert.equal(merged[0], item)
  assert.equal(item.rating, 4)
})

test('continue watching excludes completed, zero-position and absent histories', () => {
  const item = { last_watched_at: '2026-12-04', duration: 100, playback_position_seconds: 30 }
  assert.equal(unfinished(item), true)
  assert.equal(unfinished({ ...item, watched: true }), false)
  assert.equal(unfinished({ ...item, playback_position_seconds: 100 }), false)
  assert.equal(unfinished({ ...item, playback_position_seconds: 0 }), false)
  assert.equal(unfinished({ ...item, last_watched_at: null }), false)
})

test('favorites combines existing favorite and high-rating filters without losing pagination', async () => {
  const params = []
  const api = { async getList(query) {
    params.push(query)
    return { data: [{ avid: 'DEMO-1', rating: 4 }], pagination: { total: query.is_favorite ? 1 : 23 } }
  } }
  const page = await fetchFeedPage(api, 'favorite', 1)
  assert.equal(page.items.length, 1)
  assert.equal(page.more, true)
  assert.equal(params[0].is_favorite, true)
  assert.equal(params[1].min_rating, 3)
  assert.equal(params[0].page_size, 10)
})

test('latest feed uses the existing paged resource endpoint and total', async () => {
  const api = { async getList(params) {
    assert.equal(params.sort_by, 'metadata_create_time')
    assert.equal(params.page, 2)
    return { data: [{ avid: 'DEMO-11' }], pagination: { total: 11 } }
  } }
  assert.deepEqual(await fetchFeedPage(api, 'added', 2), {
    items: [{ avid: 'DEMO-11' }], more: false, total: 11,
  })
})

const packages = fileURLToPath(new URL('../node_modules/.pnpm/', import.meta.url))
const parser = readdirSync(packages).find(name => name.startsWith('@babel+parser@'))
const require = createRequire(import.meta.url)
const { parse } = require(path.join(packages, parser, 'node_modules/@babel/parser'))
const names = 's z C c m q B R u r M aU E a2 k T G a p f'.split(' ')
const entryCode = `const bridge={updateStatus:1,submitDownload:1};export{${names.map(name => `bridge as ${name}`).join(',')}}`
const fixture = `import {s as h} from './index-base.js';import {R as Card} from './ResourceCard-base.js';
const Queue={__name:"DownloadQueueMini"};const Home={__name:"HomeView"};export{Home as default};`

test('home adapter changes only the home export and shares the host runtime and actions', () => {
  const patched = patchHomeFeed(fixture, { parse, entryCode,
    collectionFile: 'AddToCollectionMenu-base.js', homeUrl: '/insights-addon/home.js' })
  parse(patched, { sourceType: 'module' })
  assert.ok(patched.includes('const Home={__name:"HomeView"}'))
  assert.ok(patched.includes('ResourceCard:Card,DownloadQueueMini:Queue'))
  assert.ok(patched.includes('export {__homeFeed as default}'))
  assert.ok(!patched.includes('addRoute'))
  assert.throws(() => patchHomeFeed('export default {}', { parse, entryCode }), /safely identify/)
  assert.throws(() => patchHomeFeed(fixture, { parse, entryCode: 'export const s=1' }), /safely identify/)
})


test('cover strategy protects unusual aspect ratios and avoids upscaling small images', async () => {
  const { coverPresentation } = await import('../home-feed/media.js')
  assert.equal(coverPresentation(1700, 1000), 'cover')
  assert.equal(coverPresentation(2400, 800), 'contain')
  assert.equal(coverPresentation(1000, 1600), 'contain')
  assert.equal(coverPresentation(640, 360), 'low-resolution')
  assert.equal(coverPresentation(1700, 1000, true), 'contain')
  assert.equal(coverPresentation(900, 750), 'cover')
  assert.equal(coverPresentation(1600, 800), 'cover')
  assert.equal(coverPresentation(0, 0), 'cover')
})

test('random feed visits every page once and a new session produces a new order', async () => {
  const { createRandomFeed } = await import('../home-feed/state.js')
  const calls = []
  const resources = Array.from({ length: 23 }, (_, index) => ({ avid: `R-${index}` }))
  const api = { async getList({ page, page_size }) {
    calls.push(page)
    assert.equal(page_size, 10)
    return { data: resources.slice((page - 1) * 10, page * 10), pagination: { total: 23 } }
  } }
  async function collect(next) {
    const items = []
    let response
    do { response = await next(); items.push(...response.items) } while (response.more)
    assert.deepEqual(await next(), { items: [], more: false, total: 23 })
    return items.map(item => item.avid)
  }
  const first = await collect(createRandomFeed(api, () => 0))
  assert.deepEqual([...calls].sort(), [1, 2, 3])
  const second = await collect(createRandomFeed(api, () => 0.999))
  assert.equal(new Set(first).size, 23)
  assert.deepEqual([...first].sort(), resources.map(item => item.avid).sort())
  assert.notDeepEqual(first, second)
})

test('random feed retries the same page after a network failure', async () => {
  const { createRandomFeed } = await import('../home-feed/state.js')
  let failed = false
  const calls = []
  const next = createRandomFeed({ async getList({ page }) {
    calls.push(page)
    if (page === 2 && !failed) { failed = true; throw new Error('offline') }
    return { data: [{ avid: String(page) }], pagination: { total: 20 } }
  } }, () => 0)
  await assert.rejects(next(), /offline/)
  assert.deepEqual((await next()).items, [{ avid: '2' }])
  assert.deepEqual((await next()).items, [{ avid: '1' }])
  assert.deepEqual(calls, [1, 2, 2])
})

test('refresh image preload deduplicates URLs and tolerates failures and timeouts', async () => {
  const { preloadImages } = await import('../home-feed/media.js')
  const requests = []
  class FakeImage {
    set src(url) {
      requests.push(url)
      if (url === 'ok') queueMicrotask(() => this.onload?.())
      if (url === 'failed') queueMicrotask(() => this.onerror?.())
    }
  }
  await preloadImages(['ok', 'ok', 'failed', 'stalled', ''], { ImageClass: FakeImage, timeout: 10 })
  assert.deepEqual(requests, ['ok', 'failed', 'stalled'])
})

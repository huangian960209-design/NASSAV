import assert from 'node:assert/strict'
import { test } from 'node:test'
import vm from 'node:vm'

import {
  BOOKMARKLET_FROM,
  buildActorProfileImportUrl,
  buildAddPageImportUrl,
  buildBookmarkletHref,
  collectJavrateActorImport,
  collectPageImportContext,
  extractAvidFromPathname,
  parseActorProfileImportQuery,
  parseBookmarkletImportQuery,
} from '../src/lib/bookmarklet.js'

test('extractAvidFromPathname handles MissAV and Jable paths', () => {
  assert.equal(extractAvidFromPathname('/cn/ssis-001-chinese-subtitle'), 'SSIS-001')
  assert.equal(extractAvidFromPathname('/videos/abc-123/'), 'ABC-123')
})

test('collectPageImportContext reads og:title and hostname source', () => {
  const location = {
    href: 'https://missav.ai/cn/ssis-100',
    pathname: '/cn/ssis-100',
    hostname: 'missav.ai',
  }
  const document = {
    title: 'SSIS-100 page',
    querySelector(selector) {
      if (selector === 'meta[property="og:title"]') {
        return { getAttribute: () => 'SSIS-100 完整標題' }
      }
      return null
    },
  }
  const ctx = collectPageImportContext(location, document)
  assert.equal(ctx.avid, 'SSIS-100')
  assert.equal(ctx.source, 'missav')
  assert.equal(ctx.title, 'SSIS-100 完整標題')
})

test('buildAddPageImportUrl and parse round-trip', () => {
  const url = buildAddPageImportUrl('https://nassav.local', {
    avid: 'STARS-001',
    pageUrl: 'https://jable.tv/videos/stars-001/',
    title: 'Sample',
    source: 'jable',
  })
  const parsed = new URL(url)
  assert.equal(parsed.pathname, '/add')
  const payload = parseBookmarkletImportQuery(parsed.searchParams)
  assert.deepEqual(payload, {
    avid: 'STARS-001',
    pageUrl: 'https://jable.tv/videos/stars-001/',
    title: 'Sample',
    source: 'jable',
  })
})

test('parseBookmarkletImportQuery rejects invalid from or avid', () => {
  assert.equal(parseBookmarkletImportQuery({ from: 'other', avid: 'ABC-1' }), null)
  assert.equal(parseBookmarkletImportQuery({ from: BOOKMARKLET_FROM, avid: 'not-valid' }), null)
})

test('buildBookmarkletHref produces javascript: URL', () => {
  const href = buildBookmarkletHref('https://127.0.0.1:9780')
  const source = decodeURIComponent(href)
  assert.ok(href.startsWith('javascript:'))
  assert.ok(source.includes('127.0.0.1:9780'))
  assert.ok(source.includes('profile_import'))
  assert.doesNotThrow(() => new Function(source.slice('javascript:'.length)))
})

test('collectJavrateActorImport reads Person json-ld', () => {
  const person = {
    '@type': 'Person',
    name: '五日市芽依',
    alternateName: ['Ayumi Kashiwagi', '柏木あゆみ'],
    birthDate: '2000-09-18',
    height: '161 cm',
    additionalProperty: [
      { name: '身長', value: '161' },
      { name: '胸圍', value: '88' },
      { name: '腰圍', value: '58' },
      { name: '臀圍', value: '87' },
      { name: '罩杯', value: 'D' },
    ],
  }
  const documentNode = {
    querySelectorAll(selector) {
      if (selector === 'script[type="application/ld+json"]') {
        return [{ textContent: JSON.stringify(person) }]
      }
      return []
    },
    querySelector() {
      return null
    },
  }
  const imported = collectJavrateActorImport(
    {
      hostname: 'www.javrate.com',
      pathname: '/actor/detail/d4b5fecd-c263-4042-a7f8-5c3e6145385f.html',
    },
    documentNode
  )
  const url = buildActorProfileImportUrl('https://nassav.local', imported)
  const parsed = parseActorProfileImportQuery(new URL(url).searchParams)
  assert.deepEqual(parsed, {
    name: '五日市芽依',
    name_zh: '',
    name_en: 'Ayumi Kashiwagi',
    birthday: '2000-09-18',
    height_cm: 161,
    bust_cm: 88,
    waist_cm: 58,
    hip_cm: 87,
    cup_size: 'D',
  })
})

test('bookmarklet script navigates a JavRate actress page into NASSAV', () => {
  const person = {
    '@type': 'Person',
    name: '五日市芽依',
    alternateName: ['Ayumi Kashiwagi'],
    birthDate: '2000-09-18',
    additionalProperty: [
      { name: '身長', value: '161' },
      { name: '胸圍', value: '88' },
      { name: '腰圍', value: '58' },
      { name: '臀圍', value: '87' },
      { name: '罩杯', value: 'D' },
    ],
  }
  const documentNode = {
    querySelectorAll(selector) {
      if (selector === 'script[type="application/ld+json"]') {
        return [{ textContent: JSON.stringify(person) }]
      }
      return []
    },
    querySelector() {
      return null
    },
    title: '',
  }
  const location = {
    hostname: 'www.javrate.com',
    pathname: '/actor/detail/example.html',
    href: 'https://www.javrate.com/actor/detail/example.html',
  }
  const sandbox = { URL, JSON, alert() {}, document: documentNode, window: { location } }
  vm.createContext(sandbox)
  const source = decodeURIComponent(
    buildBookmarkletHref('https://nassav.local').slice('javascript:'.length)
  )
  vm.runInContext(source, sandbox)
  const landed = new URL(sandbox.window.location.href)
  assert.equal(landed.origin, 'https://nassav.local')
  assert.equal(landed.pathname, '/resources/actors')
  assert.equal(landed.searchParams.get('cup_size'), 'D')
  assert.equal(landed.searchParams.get('bust_cm'), '88')
  assert.equal(landed.searchParams.get('catalog_work_count'), null)
  assert.equal(landed.searchParams.get('catalog_photo_count'), null)
  assert.equal(landed.searchParams.get('name'), '五日市芽依')
})

test('collectJavrateActorImport ignores other sites', () => {
  assert.equal(
    collectJavrateActorImport({ hostname: 'missav.ai', pathname: '/cn/ssis-100' }, {}),
    null
  )
  assert.equal(parseActorProfileImportQuery({ from: 'bookmarklet', avid: 'SSIS-001' }), null)
})

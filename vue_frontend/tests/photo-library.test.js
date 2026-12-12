import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readFileSync, readdirSync } from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { masonry, columnCount, visibleTiles } from '../photo-library/layout.js'
import { mergePhotos } from '../photo-library/paging.js'
import { buildPhotoBridge, patchPhotoEntry } from '../../desktop/scripts/photo-library-adapter.mjs'

test('photo masonry preserves aspect ratio and packs the shortest column', () => {
  assert.deepEqual(
    [400, 700, 1000, 1400, 1800, 2200].map((width) => columnCount(width)),
    [2, 3, 4, 6, 7, 8]
  )
  const rows = [
    { id: 'a', width: 100, height: 200 },
    { id: 'b', width: 100, height: 100 },
    { id: 'c', width: 100, height: 300 },
  ]
  const { tiles } = masonry(rows, 410)
  assert.equal(tiles[0].height, 398)
  assert.equal(tiles[1].x, 211)
  assert.equal(tiles[2].y, 215)
  assert.equal(tiles[2].x, 211)
  for (const tile of tiles)
    assert.equal(tile.height / tile.width, tile.item.height / tile.item.width)
  assert.deepEqual(
    visibleTiles(tiles, 500, 100, 0).map((tile) => tile.item.id),
    ['c']
  )
})

for (const count of [3, 48, 200, 1000]) {
  test(`infinite gallery packs ${count} photos without duplicates or moving existing tiles`, () => {
    const input = Array.from({ length: count }, (_, id) => ({
      id: String(id),
      width: 400,
      height: [200, 600, 900][id % 3],
    }))
    let loaded = []
    for (let offset = 0; offset < count; offset += 48) {
      const before = masonry(loaded, 1200).tiles
      const batch = input.slice(offset, offset + 48)
      loaded = mergePhotos(loaded, [...batch, ...batch])
      const after = masonry(loaded, 1200).tiles
      assert.deepEqual(after.slice(0, before.length), before)
    }
    assert.deepEqual(
      loaded.map((item) => item.id),
      input.map((item) => item.id)
    )
    const layout = masonry(loaded, 1200)
    assert.ok(visibleTiles(layout.tiles, 0, 800).length <= 48)
    assert.equal(
      masonry(input.slice(0, 3), 1800).tiles[0].width,
      masonry(input, 1800).tiles[0].width
    )
  })
}

const root = fileURLToPath(new URL('../../', import.meta.url))
const packages = path.join(root, 'vue_frontend/node_modules/.pnpm')
const require = createRequire(import.meta.url)
const { parse } = require(
  path.join(
    packages,
    readdirSync(packages).find((name) => name.startsWith('@babel+parser@')),
    'node_modules/@babel/parser'
  )
)
const compiler = require(
  path.join(
    packages,
    readdirSync(packages).find((name) => name.startsWith('@vue+compiler-sfc@')),
    'node_modules/@vue/compiler-sfc'
  )
)
const baseline = path.join(root, 'desktop/build/native-runtime/frontend/dist')
const exists = (() => {
  try {
    return readFileSync(path.join(baseline, 'insights-base-index.html'), 'utf8')
  } catch {
    return null
  }
})()

test(
  'photo shell integration compiles shared search and cycles all three libraries',
  { skip: !exists && 'Preserved sidebar base unavailable' },
  () => {
    const entry = exists.match(/src="\/assets\/([^"?]+\.js)"/)[1]
    const source = readFileSync(path.join(baseline, 'assets', entry), 'utf8')
    const patched = patchPhotoEntry(source, { parse, bridge: 'PhotoLibrary.js' })
    assert.ok(patched.includes('const modes=["resources","x","photos"]'))
    assert.ok(patched.includes('"/photos/favorites"'))
    assert.ok(patched.includes('path:"/x"'))
    assert.throws(() =>
      patchPhotoEntry(source.replace('function ye(){if(sw()', 'function ye(){if(other()'), {
        parse,
        bridge: 'PhotoLibrary.js',
      })
    )
    const bridge = buildPhotoBridge({
      compiler,
      parse,
      searchSource: readFileSync(
        path.join(root, 'vue_frontend/src/components/ResourceSearchBar.vue'),
        'utf8'
      ),
      entry,
      entryCode: source,
      pagination: 'ResourcePagination.js',
      photoUrl: '/photos.js',
    })
    assert.ok(bridge.includes('SearchBar:PhotoSearchBar'))
    assert.ok(!bridge.includes('from "vue"'))
    assert.ok(bridge.includes('searchOnly'))
    parse(bridge, { sourceType: 'module' })
  }
)

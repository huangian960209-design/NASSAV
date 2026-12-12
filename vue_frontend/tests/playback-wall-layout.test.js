import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import {
  WALL_TILE_H,
  WALL_TILE_W,
  clampWallCamera,
  expandedWallRect,
  visibleWallTiles,
  wallShape,
  wallTileAtIndex,
} from '../src/lib/playback-wall-layout.js'

const COVER_RATIO = WALL_TILE_W / WALL_TILE_H

describe('playback wall layout', () => {
  it('keeps every tile at the cover ratio', () => {
    for (let index = 0; index < 41; index += 1) {
      const tile = wallTileAtIndex(41, index)
      assert.ok(tile)
      assert.ok(Math.abs(tile.width / tile.height - COVER_RATIO) < 1e-9)
    }
  })

  it('packs a rectangle that reaches the right and the bottom', () => {
    const count = 96
    const shape = wallShape(count)
    const tiles = Array.from({ length: count }, (_, index) => wallTileAtIndex(count, index))
    const right = Math.max(...tiles.map((tile) => tile.x + tile.width))
    const bottom = Math.max(...tiles.map((tile) => tile.y + tile.height))
    assert.ok(Math.abs(right - shape.width) < 1)
    assert.ok(Math.abs(bottom - shape.height) < 1)
    assert.ok(shape.width > 1800)
    assert.ok(shape.height > 900)
    assert.equal(
      tiles.some((tile) => tile.x + tile.width > shape.width * 0.72),
      true
    )
    assert.equal(
      tiles.some((tile) => tile.y + tile.height > shape.height * 0.72),
      true
    )
    for (let left = 0; left < tiles.length; left += 1) {
      for (let rightIndex = left + 1; rightIndex < tiles.length; rightIndex += 1) {
        const a = tiles[left]
        const b = tiles[rightIndex]
        const overlaps =
          a.x < b.x + b.width - 0.5 &&
          a.x + a.width > b.x + 0.5 &&
          a.y < b.y + b.height - 0.5 &&
          a.y + a.height > b.y + 0.5
        assert.equal(overlaps, false)
      }
    }
  })

  it('uses more than one tile size', () => {
    const tiles = Array.from({ length: 20 }, (_, index) => wallTileAtIndex(20, index))
    const sizes = new Set(tiles.map((tile) => Math.round(tile.width)))
    assert.ok(sizes.size >= 2)
  })

  it('only returns tiles near the viewport', () => {
    const tiles = visibleWallTiles(80, { x: 16, y: 16, scale: 1 }, { width: 1280, height: 800 })
    assert.ok(tiles.length > 0)
    assert.ok(tiles.length < 80)
    assert.equal(new Set(tiles.map((tile) => tile.key)).size, tiles.length)
  })

  it('keeps an expanded tile at the cover ratio', () => {
    const tile = wallTileAtIndex(14, 6)
    assert.ok(tile)
    const expanded = expandedWallRect(tile)
    assert.ok(expanded.width > tile.width)
    assert.ok(Math.abs(expanded.width / expanded.height - COVER_RATIO) < 1e-9)
  })

  it('centers the wall when it is smaller than the viewport', () => {
    const camera = clampWallCamera(
      { x: 16, y: 16, scale: 0.35 },
      { width: 1600, height: 900 },
      { width: 400, height: 300 }
    )
    assert.equal(camera.x, (1600 - 400 * 0.35) / 2)
    assert.equal(camera.y, (900 - 300 * 0.35) / 2)
  })

  it('gives a new seed different sizes and neighbors', () => {
    const first = Array.from({ length: 41 }, (_, index) => wallTileAtIndex(41, index, 1))
    const second = Array.from({ length: 41 }, (_, index) => wallTileAtIndex(41, index, 2))
    const moved = first.some((tile, index) => {
      const other = second[index]
      return (
        tile &&
        other &&
        (tile.x !== other.x || tile.y !== other.y || tile.width !== other.width)
      )
    })
    assert.equal(moved, true)
    for (const tile of second) {
      assert.ok(tile)
      assert.ok(Math.abs(tile.width / tile.height - COVER_RATIO) < 1e-9)
    }
    const shape = wallShape(41, 2)
    const right = Math.max(...second.map((tile) => (tile ? tile.x + tile.width : 0)))
    const bottom = Math.max(...second.map((tile) => (tile ? tile.y + tile.height : 0)))
    assert.ok(Math.abs(right - shape.width) < 1)
    assert.ok(Math.abs(bottom - shape.height) < 1)
  })

  it('grows to the right and downward without moving earlier tiles', () => {
    const small = wallShape(8)
    const grown = wallShape(120)
    assert.ok(grown.width > small.width + 200)
    assert.ok(grown.height > small.height + 200)
    const early = wallTileAtIndex(8, 0)
    const later = wallTileAtIndex(120, 0)
    assert.ok(early && later)
    assert.equal(later.x, early.x)
    assert.equal(later.y, early.y)
    assert.equal(later.width, early.width)
    assert.equal(later.height, early.height)
  })
})

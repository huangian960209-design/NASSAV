/**
 * 播放牆的矩形拼貼。
 * 每一格都是資源庫封面的 16:9，大小落在相近範圍。
 * 影片變多時，牆會往比較短的那一邊長：往右、往下、往右下都還有封面。
 * 已經排好的格子不會因為後面又載入而移動。最後一道若還沒排滿，邊緣可以先短一截。
 */

export const WALL_TILE_W = 320
export const WALL_TILE_H = 180
export const WALL_GAP = 8
const MIN_TILE_W = 260
const MAX_TILE_W = 640
const TARGET_ASPECT = 1.75
const INITIAL_COUNT = 6
const INITIAL_TILE_W = 360

/**
 * @param {number} width
 */
function coverHeight(width) {
  return (width * WALL_TILE_H) / WALL_TILE_W
}

/**
 * @param {number} height
 */
function coverWidth(height) {
  return (height * WALL_TILE_W) / WALL_TILE_H
}

/**
 * 挑一個能把這一道鋪滿、又落在尺寸範圍裡的格數。
 * @param {number} span
 * @param {number} minSize
 * @param {number} maxSize
 * @param {number} pattern
 * @param {(() => number) | null} random
 */
function chooseCount(span, minSize, maxSize, pattern, random) {
  /** @type {number[]} */
  const fitting = []
  const maxCount = Math.max(1, Math.ceil((span + WALL_GAP) / (minSize + WALL_GAP)))
  for (let count = 1; count <= maxCount; count += 1) {
    const size = (span - (count - 1) * WALL_GAP) / count
    if (size >= minSize - 1e-6 && size <= maxSize + 1e-6) fitting.push(count)
  }
  if (!fitting.length) return 1
  if (random) return fitting[Math.floor(random() * fitting.length)]
  return fitting[pattern % fitting.length]
}

/**
 * @param {number} seed
 */
function mulberry32(seed) {
  let state = seed >>> 0
  return () => {
    state = (state + 0x6d2b79f5) | 0
    let value = Math.imul(state ^ (state >>> 15), 1 | state)
    value = (value + Math.imul(value ^ (value >>> 7), 61 | value)) ^ value
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296
  }
}

/**
 * @param {number[]} order
 * @param {() => number} random
 */
function shuffle(order, random) {
  for (let index = order.length - 1; index > 0; index -= 1) {
    const swap = Math.floor(random() * (index + 1))
    const current = order[index]
    order[index] = order[swap]
    order[swap] = current
  }
}

/**
 * @param {number} width
 * @param {number} height
 * @param {number} pattern
 * @param {(() => number) | null} random
 */
function openStrip(width, height, pattern, random) {
  if (width === 0) {
    const tileW = INITIAL_TILE_W
    return {
      kind: 'row',
      planned: INITIAL_COUNT,
      tileW,
      tileH: coverHeight(tileW),
      x: 0,
      y: 0,
    }
  }
  if (width / height > TARGET_ASPECT) {
    const planned = chooseCount(width, MIN_TILE_W, MAX_TILE_W, pattern, random)
    const tileW = (width - (planned - 1) * WALL_GAP) / planned
    return {
      kind: 'row',
      planned,
      tileW,
      tileH: coverHeight(tileW),
      x: 0,
      y: height + WALL_GAP,
    }
  }
  const minH = coverHeight(MIN_TILE_W)
  const maxH = coverHeight(MAX_TILE_W)
  const planned = chooseCount(height, minH, maxH, pattern, random)
  const tileH = (height - (planned - 1) * WALL_GAP) / planned
  return {
    kind: 'col',
    planned,
    tileW: coverWidth(tileH),
    tileH,
    x: width + WALL_GAP,
    y: 0,
  }
}

function computeWall(count, seed = 0) {
  const total = Math.max(0, count)
  /** @type {{ x: number, y: number, width: number, height: number, index: number, key: string }[]} */
  const tiles = []
  if (!total) return { width: 0, height: 0, tiles }

  const random = seed ? mulberry32(seed) : null
  let pattern = 0
  let width = 0
  let height = 0
  let strip = openStrip(width, height, pattern, random)
  let filled = 0

  while (tiles.length < total) {
    if (filled >= strip.planned) {
      if (strip.kind === 'row') {
        width = strip.planned * strip.tileW + (strip.planned - 1) * WALL_GAP
        height = strip.y + strip.tileH
      } else {
        width = strip.x + strip.tileW
        height = strip.planned * strip.tileH + (strip.planned - 1) * WALL_GAP
      }
      pattern += 1
      strip = openStrip(width, height, pattern, random)
      filled = 0
    }
    const slot = filled
    const index = tiles.length
    tiles.push({
      x: strip.kind === 'row' ? strip.x + slot * (strip.tileW + WALL_GAP) : strip.x,
      y: strip.kind === 'col' ? strip.y + slot * (strip.tileH + WALL_GAP) : strip.y,
      width: strip.tileW,
      height: strip.tileH,
      index,
      key: String(index),
    })
    filled += 1
  }

  if (random && tiles.length > 1) {
    const order = tiles.map((tile) => tile.index)
    shuffle(order, mulberry32(seed ^ 0x9e3779b9))
    tiles.forEach((tile, slot) => {
      tile.index = order[slot]
      tile.key = String(order[slot])
    })
  }
  const right = tiles.reduce((edge, tile) => Math.max(edge, tile.x + tile.width), 0)
  const bottom = tiles.reduce((edge, tile) => Math.max(edge, tile.y + tile.height), 0)
  return { width: right, height: bottom, tiles }
}

let cachedCount = -1
let cachedSeed = -1
/** @type {ReturnType<typeof computeWall> | null} */
let cachedLayout = null

/**
 * @param {number} count
 * @param {number} [seed]
 */
function layoutWall(count, seed = 0) {
  const safeSeed = seed || 0
  if (cachedLayout && cachedCount === count && cachedSeed === safeSeed) return cachedLayout
  cachedLayout = computeWall(count, safeSeed)
  cachedCount = count
  cachedSeed = safeSeed
  return cachedLayout
}

/**
 * @param {number} count
 * @param {number} [seed]
 */
export function wallShape(count, seed = 0) {
  const layout = layoutWall(count, seed)
  return { width: layout.width, height: layout.height }
}

/**
 * @param {number} count
 * @param {number} index
 * @param {number} [seed]
 */
export function wallTileAtIndex(count, index, seed = 0) {
  if (index < 0 || index >= count) return null
  return layoutWall(count, seed).tiles.find((tile) => tile.index === index) ?? null
}

/**
 * @param {{ x: number, y: number, width: number, height: number }} a
 * @param {{ x: number, y: number, width: number, height: number }} b
 */
function intersects(a, b) {
  return a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y
}

/**
 * @param {number} count
 * @param {{ x: number, y: number, scale: number }} camera
 * @param {{ width: number, height: number }} viewport
 * @param {number} [seed]
 */
export function visibleWallTiles(count, camera, viewport, seed = 0) {
  if (!count || !viewport.width || !viewport.height || camera.scale <= 0) return []
  const pad = 160 / camera.scale
  const view = {
    x: -camera.x / camera.scale - pad,
    y: -camera.y / camera.scale - pad,
    width: viewport.width / camera.scale + pad * 2,
    height: viewport.height / camera.scale + pad * 2,
  }
  return layoutWall(count, seed).tiles.filter((tile) => intersects(tile, view))
}

/**
 * 選中的磁貼放大，仍保持 16:9。
 * @param {{ x: number, y: number, width: number, height: number }} tile
 */
export function expandedWallRect(tile) {
  const width = tile.width + WALL_TILE_W
  const height = (width * WALL_TILE_H) / WALL_TILE_W
  return {
    x: Math.max(0, tile.x + (tile.width - width) / 2),
    y: Math.max(0, tile.y + (tile.height - height) / 2),
    width,
    height,
  }
}

/**
 * @param {{ x: number, y: number, scale: number }} camera
 * @param {{ width: number, height: number }} viewport
 * @param {{ width: number, height: number }} extent
 */
export function clampWallCamera(camera, viewport, extent) {
  const limit = (value, content, screen) => {
    const scaled = content * camera.scale
    if (scaled <= screen) return (screen - scaled) / 2
    const min = Math.min(16, screen - scaled - 16)
    return Math.min(16, Math.max(min, value))
  }
  return {
    ...camera,
    x: limit(camera.x, extent.width, viewport.width),
    y: limit(camera.y, extent.height, viewport.height),
  }
}

export function wallBlockHeight() {
  return WALL_TILE_H * 2 + WALL_GAP
}

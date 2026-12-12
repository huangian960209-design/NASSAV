import { timestampPercent } from './timestamps.js'

/** 控制柄可點擊範圍（px）。落在 32–44 之間，不必點中三角形本體。 */
export const HANDLE_HIT_PX = 40

/** 時間軸上每個區段至少要有的可點寬度。 */
export const RANGE_HIT_PX = 40

/** 短片段標籤的寬度，以及兩枚標籤中心至少要分開的距離。 */
export const CALLOUT_CHIP_WIDTH = 84
export const CALLOUT_PAIR_SPREAD = 96

/** 區段在時間軸上窄於這個寬度，或實際時長不超過 ULTRA_SHORT_SECONDS，就開局部放大。 */
export const ULTRA_SHORT_GAP_PX = 48
export const ULTRA_SHORT_SECONDS = 2

/** 以 30fps 為一格。 */
export const FRAME_SECONDS = 1 / 30

/**
 * @param {number} seconds
 * @param {number} [frame]
 */
export function snapToFrame(seconds, frame = FRAME_SECONDS) {
  const step = frame > 0 ? frame : FRAME_SECONDS
  const snapped = Math.round((Number(seconds) || 0) / step) * step
  return Math.round(snapped * 1000) / 1000
}

/**
 * 片段在畫面上夠開時，兩端三角貼在時間軸上。
 * 太近時改成左右分開的 IN / OUT 標籤，並夾在軌道範圍內。
 * @param {{ startSeconds: number, endSeconds: number, duration: number, trackWidthPx: number }} input
 */
export function layoutRangeHandles({ startSeconds, endSeconds, duration, trackWidthPx }) {
  const width = Math.max(0, Number(trackWidthPx) || 0)
  const startPct = timestampPercent(startSeconds, duration)
  const endPct = timestampPercent(endSeconds, duration)
  const gapPx = (Math.abs(endPct - startPct) / 100) * width
  const span = Math.max(0, Number(endSeconds) - Number(startSeconds))
  const callout = width > 0 && gapPx < CALLOUT_PAIR_SPREAD
  let startShift = 0
  let endShift = 0
  if (callout) {
    const startX = (startPct / 100) * width
    const endX = (endPct / 100) * width
    const mid = (startX + endX) / 2
    let startCenter = mid - CALLOUT_PAIR_SPREAD / 2
    let endCenter = mid + CALLOUT_PAIR_SPREAD / 2
    const half = CALLOUT_CHIP_WIDTH / 2
    const minCenter = half
    const maxCenter = Math.max(half, width - half)
    if (startCenter < minCenter) {
      const delta = minCenter - startCenter
      startCenter += delta
      endCenter += delta
    }
    if (endCenter > maxCenter) {
      const delta = endCenter - maxCenter
      startCenter -= delta
      endCenter -= delta
    }
    startCenter = Math.min(Math.max(startCenter, minCenter), maxCenter)
    endCenter = Math.min(Math.max(endCenter, minCenter), maxCenter)
    startShift = startCenter - startX
    endShift = endCenter - endX
  }
  return {
    gapPx,
    crowded: callout,
    callout,
    ultraShort: width > 0 && (gapPx < ULTRA_SHORT_GAP_PX || span <= ULTRA_SHORT_SECONDS),
    start: { shiftPx: startShift },
    end: { shiftPx: endShift },
  }
}

/**
 * 多個短片段的標籤若水平重疊，就往上多排一列。
 * @param {Array<{ key: string, left: number, right: number }>} entries
 * @returns {Map<string, number>}
 */
export function assignCalloutRows(entries) {
  const sorted = [...entries].sort((a, b) => a.left - b.left || a.right - b.right)
  /** @type {Array<Array<{ left: number, right: number }>>} */
  const rows = []
  const result = new Map()
  for (const entry of sorted) {
    let row = 0
    for (; row < rows.length; row += 1) {
      const blocked = rows[row].some((span) => entry.left < span.right && entry.right > span.left)
      if (!blocked) break
    }
    if (!rows[row]) rows[row] = []
    rows[row].push({ left: entry.left, right: entry.right })
    result.set(entry.key, row)
  }
  return result
}

/**
 * @param {number} startSeconds
 * @param {number} endSeconds
 * @param {number} duration
 * @param {number} trackWidthPx
 * @param {{ start: { shiftPx: number }, end: { shiftPx: number } }} layout
 */
export function calloutSpan(startSeconds, endSeconds, duration, trackWidthPx, layout) {
  const width = Math.max(0, Number(trackWidthPx) || 0)
  const startX = (timestampPercent(startSeconds, duration) / 100) * width + (layout.start?.shiftPx || 0)
  const endX = (timestampPercent(endSeconds, duration) / 100) * width + (layout.end?.shiftPx || 0)
  const half = CALLOUT_CHIP_WIDTH / 2
  return {
    left: Math.min(startX, endX) - half,
    right: Math.max(startX, endX) + half,
  }
}

/**
 * 短區段平常只佔時間軸上的一個點。滑鼠靠近同一群時，才展開成至少 RANGE_HIT_PX 的色塊。
 * 單獨的短區段貼著自己的位置展開；擠在一起的則在時間軸上左右分開。
 * @param {Array<{ key: string, startSeconds: number, endSeconds: number }>} ranges
 * @param {number} duration
 * @param {number} trackWidthPx
 */
export function layoutRangeHitTargets(ranges, duration, trackWidthPx) {
  const width = Math.max(0, Number(trackWidthPx) || 0)
  const items = ranges.map((range) => {
    const startX = width * (timestampPercent(range.startSeconds, duration) / 100)
    const endX = width * (timestampPercent(range.endSeconds, duration) / 100)
    const span = Math.max(0, endX - startX)
    return {
      key: range.key,
      mid: (startX + endX) / 2,
      span,
      left: 0,
      width: RANGE_HIT_PX,
      row: 0,
      lifted: false,
      expandable: false,
      clusterId: null,
    }
  })
  if (width <= 0) return items

  const narrow = []
  for (const item of items) {
    if (item.span >= RANGE_HIT_PX) {
      item.left = Math.min(Math.max(item.mid - item.span / 2, 0), Math.max(0, width - item.span))
      item.width = item.span
    } else {
      narrow.push(item)
    }
  }

  narrow.sort((a, b) => a.mid - b.mid)
  /** @type {Array<Array<(typeof items)[number]>>} */
  const clusters = []
  for (const item of narrow) {
    const last = clusters[clusters.length - 1]
    const prev = last?.[last.length - 1]
    if (prev && item.mid - prev.mid < RANGE_HIT_PX) last.push(item)
    else clusters.push([item])
  }

  const pitch = RANGE_HIT_PX + 4
  const wide = items.filter((item) => item.span >= RANGE_HIT_PX)
  clusters.forEach((cluster, clusterIndex) => {
    const clusterId = `cluster-${clusterIndex}`
    if (cluster.length === 1) {
      const item = cluster[0]
      item.width = RANGE_HIT_PX
      item.left = Math.min(Math.max(item.mid - RANGE_HIT_PX / 2, 0), Math.max(0, width - RANGE_HIT_PX))
      const blocked = wide.some(
        (other) => item.left < other.left + other.width && item.left + item.width > other.left
      )
      item.row = blocked ? 1 : 0
      item.lifted = blocked
      item.expandable = true
      item.clusterId = clusterId
      return
    }
    const maxPerRow = Math.max(1, Math.floor((width + 4) / pitch))
    const mid = (cluster[0].mid + cluster[cluster.length - 1].mid) / 2
    cluster.forEach((item, index) => {
      const row = Math.floor(index / maxPerRow)
      const col = index % maxPerRow
      const count = Math.min(maxPerRow, cluster.length - row * maxPerRow)
      const total = count * pitch - 4
      const origin = Math.min(Math.max(mid - total / 2, 0), Math.max(0, width - total))
      item.left = origin + col * pitch
      item.width = RANGE_HIT_PX
      item.row = row
      item.lifted = true
      item.expandable = true
      item.clusterId = clusterId
    })
  })
  return items
}

/**
 * 局部放大視窗：讓起訖控制柄在放大軌上至少分開約一個點擊範圍。
 * @param {number} startSeconds
 * @param {number} endSeconds
 * @param {number} duration
 * @param {number} loupeWidthPx
 */
export function zoomWindowForRange(startSeconds, endSeconds, duration, loupeWidthPx) {
  const dur = Math.max(0, Number(duration) || 0)
  const start = Math.max(0, Math.min(Number(startSeconds) || 0, dur))
  const end = Math.max(start, Math.min(Number(endSeconds) || 0, dur))
  const span = Math.max(end - start, FRAME_SECONDS)
  const loupe = Math.max(HANDLE_HIT_PX * 2, Number(loupeWidthPx) || 260)
  const secondsForHandleGap = (span / HANDLE_HIT_PX) * loupe
  const windowSpan = Math.min(
    dur || secondsForHandleGap,
    Math.max(span * 3, secondsForHandleGap, span + FRAME_SECONDS * 16)
  )
  const mid = (start + end) / 2
  let windowStart = mid - windowSpan / 2
  let windowEnd = mid + windowSpan / 2
  if (windowStart < 0) {
    windowEnd -= windowStart
    windowStart = 0
  }
  if (dur > 0 && windowEnd > dur) {
    windowStart -= windowEnd - dur
    windowEnd = dur
  }
  windowStart = Math.max(0, windowStart)
  if (windowEnd <= windowStart) windowEnd = windowStart + FRAME_SECONDS
  return {
    windowStart,
    windowEnd: dur > 0 ? Math.min(dur, windowEnd) : windowEnd,
  }
}

/**
 * @param {number} clientX
 * @param {{ left: number, width: number }} rect
 * @param {number} windowStart
 * @param {number} windowEnd
 */
export function timeAtClientX(clientX, rect, windowStart, windowEnd) {
  const width = rect?.width || 0
  if (width <= 0) return windowStart
  const ratio = Math.min(1, Math.max(0, (clientX - rect.left) / width))
  return windowStart + ratio * (windowEnd - windowStart)
}

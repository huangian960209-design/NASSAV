/** 時:分、時:分:秒，可選小數秒（影格調整後寫回備註） */
const TIME_BODY = String.raw`\d{1,2}:\d{2}(?::\d{2})?(?:\.\d{1,3})?`

/** 匹配 [12:34]、12:34、1:23:45、12:34.5 等時間格式（不含區段） */
export const TIMESTAMP_REGEX = new RegExp(
  `\\[(${TIME_BODY})\\]|(?<![\\d:])(${TIME_BODY})(?![\\d:.])`,
  'g'
)

/** 區段：[12:34~15:00] 或 [1:05:10.033~1:10:00]（波浪號分隔起訖） */
export const TIMESTAMP_RANGE_REGEX = new RegExp(`\\[(${TIME_BODY})~(${TIME_BODY})\\]`, 'g')

/** 區段標記色盤（對應 tailwind / CSS 變數，循環使用） */
export const TIMELINE_RANGE_COLOR_TOKENS = [
  'accent-secondary',
  'accent-tertiary',
  'accent-primary',
  'accent-danger',
]

/**
 * @param {number} colorIndex
 * @returns {Record<string, string>}
 */
export function getTimelineRangeColorStyles(colorIndex) {
  const len = TIMELINE_RANGE_COLOR_TOKENS.length
  const idx = ((Number(colorIndex) || 0) % len + len) % len
  const token = TIMELINE_RANGE_COLOR_TOKENS[idx]
  const cssVar = `var(--${token})`
  return {
    '--range-color': cssVar,
    '--range-band': `color-mix(in srgb, ${cssVar} 48%, transparent)`,
    '--range-band-edge': `color-mix(in srgb, ${cssVar} 32%, transparent)`,
    '--range-pin': cssVar,
    '--range-pin-start': cssVar,
    '--range-pin-end': `color-mix(in srgb, ${cssVar} 78%, white)`,
  }
}

export function parseTimestampToSeconds(timeStr) {
  const parts = timeStr.split(':').map(Number)
  if (parts.some((p) => Number.isNaN(p))) return 0
  if (parts.length === 2) return parts[0] * 60 + parts[1]
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2]
  return 0
}

export function formatTimestampForCopy(matched) {
  return matched.replace(/^\[|\]$/g, '')
}

/** 將秒數格式化為備註用方括號時間戳，例如 [47:37] 或 [1:05:10] */
export function formatSecondsToBracketTimestamp(totalSeconds) {
  const seconds = Math.max(0, Math.floor(Number(totalSeconds) || 0))
  const h = Math.floor(seconds / 3600)
  const m = Math.floor((seconds % 3600) / 60)
  const s = seconds % 60
  const pad2 = (n) => String(n).padStart(2, '0')
  if (h > 0) {
    return `[${h}:${pad2(m)}:${pad2(s)}]`
  }
  return `[${m}:${pad2(s)}]`
}

/**
 * 時鐘文字。整秒維持 12:34；有小數時保留到毫秒並去掉尾端 0，例如 12:34.5、0:01.033。
 * @param {number} totalSeconds
 */
export function formatRangeClock(totalSeconds) {
  const value = Math.max(0, Number(totalSeconds) || 0)
  const rounded = Math.round(value * 1000) / 1000
  const whole = Math.floor(rounded + 1e-9)
  const h = Math.floor(whole / 3600)
  const m = Math.floor((whole % 3600) / 60)
  const s = whole % 60
  const pad2 = (n) => String(n).padStart(2, '0')
  let clock = h > 0 ? `${h}:${pad2(m)}:${pad2(s)}` : `${m}:${pad2(s)}`
  const millis = Math.round((rounded - whole) * 1000)
  if (millis > 0) {
    clock += `.${String(millis).padStart(3, '0').replace(/0+$/, '')}`
  }
  return clock
}

/**
 * 區段時間戳，例如 [12:34~15:00]。非整秒會保留小數。
 * @param {number} startSeconds
 * @param {number} endSeconds
 */
export function formatSecondsToBracketRangeTimestamp(startSeconds, endSeconds) {
  const start = Math.max(0, Number(startSeconds) || 0)
  const end = Math.max(start, Number(endSeconds) || 0)
  return `[${formatRangeClock(start)}~${formatRangeClock(end)}]`
}

function collectRangeSpans(text) {
  /** @type {Array<{ start: number, end: number }>} */
  const spans = []
  if (!text) return spans
  for (const match of text.matchAll(TIMESTAMP_RANGE_REGEX)) {
    if (match.index === undefined) continue
    spans.push({ start: match.index, end: match.index + match[0].length })
  }
  return spans
}

function overlapsRange(index, length, spans) {
  const end = index + length
  return spans.some((span) => index < span.end && end > span.start)
}

/**
 * @returns {Array<
 *   | { type: 'text', value: string }
 *   | { type: 'timestamp', value: string, seconds: number, display: string }
 *   | { type: 'range', value: string, startSeconds: number, endSeconds: number, display: string }
 * >}
 */
export function splitNoteByTimestamps(text) {
  if (!text) return []

  const rangeSpans = collectRangeSpans(text)
  /** @type {Array<{ index: number, length: number, segment: object }>} */
  const tokens = []

  for (const match of text.matchAll(TIMESTAMP_RANGE_REGEX)) {
    const raw = match[0]
    const startLabel = match[1]
    const endLabel = match[2]
    if (match.index === undefined || !startLabel || !endLabel) continue
    const startSeconds = parseTimestampToSeconds(startLabel)
    const endSeconds = parseTimestampToSeconds(endLabel)
    tokens.push({
      index: match.index,
      length: raw.length,
      segment: {
        type: 'range',
        value: raw,
        startSeconds,
        endSeconds,
        display: `${startLabel}~${endLabel}`,
      },
    })
  }

  for (const match of text.matchAll(TIMESTAMP_REGEX)) {
    const raw = match[0]
    const captured = match[1] ?? match[2]
    if (!captured || match.index === undefined) continue
    if (overlapsRange(match.index, raw.length, rangeSpans)) continue
    tokens.push({
      index: match.index,
      length: raw.length,
      segment: {
        type: 'timestamp',
        value: raw,
        seconds: parseTimestampToSeconds(captured),
        display: captured,
      },
    })
  }

  tokens.sort((a, b) => a.index - b.index)

  const segments = []
  let lastIndex = 0
  for (const token of tokens) {
    if (token.index > lastIndex) {
      segments.push({ type: 'text', value: text.slice(lastIndex, token.index) })
    }
    segments.push(token.segment)
    lastIndex = token.index + token.length
  }

  if (lastIndex < text.length) {
    segments.push({ type: 'text', value: text.slice(lastIndex) })
  }

  return segments.length > 0 ? segments : [{ type: 'text', value: text }]
}

/**
 * 從備註中移除第一個與 raw 完全相同的時間戳或區段標記。
 * @param {string} text
 * @param {string} raw 例如 `[12:34]` 或 `[12:34~15:00]`
 */
export function removeNoteTimestampByRaw(text, raw) {
  if (!text || !raw) return text || ''
  const segments = splitNoteByTimestamps(text)
  let removed = false
  const kept = []
  for (const seg of segments) {
    if (
      !removed &&
      (seg.type === 'timestamp' || seg.type === 'range') &&
      seg.value === raw
    ) {
      removed = true
      continue
    }
    kept.push(seg)
  }
  if (!removed) return text
  return kept.map((seg) => seg.value).join('')
}

/**
 * 用新的起訖取代備註裡第一個相同 raw 的區段。整秒格式與原本相容。
 * @param {string} text
 * @param {string} raw 例如 `[12:34~15:00]`
 * @param {number} startSeconds
 * @param {number} endSeconds
 */
export function replaceNoteRangeByRaw(text, raw, startSeconds, endSeconds) {
  if (!text || !raw) return text || ''
  const nextRaw = formatSecondsToBracketRangeTimestamp(startSeconds, endSeconds)
  if (nextRaw === raw) return text
  const segments = splitNoteByTimestamps(text)
  let replaced = false
  const next = segments.map((seg) => {
    if (!replaced && seg.type === 'range' && seg.value === raw) {
      replaced = true
      return nextRaw
    }
    return seg.value
  })
  if (!replaced) return text
  return next.join('')
}

/**
 * Unique timestamp markers from note text, sorted by time.
 * @param {string} text
 * @returns {Array<{ kind: 'point', seconds: number, display: string, raw: string }>}
 */
export function extractNoteTimestamps(text) {
  return extractNoteTimelineMarkers(text).filter((item) => item.kind === 'point')
}

/**
 * @param {string} text
 * @returns {Array<
 *   | { kind: 'point', seconds: number, display: string, raw: string }
 *   | { kind: 'range', startSeconds: number, endSeconds: number, display: string, raw: string, colorIndex: number }
 * >}
 */
export function extractNoteTimelineMarkers(text) {
  const segments = splitNoteByTimestamps(text || '')
  /** @type {Map<string, object>} */
  const byKey = new Map()

  for (const segment of segments) {
    if (segment.type === 'timestamp') {
      const key = `p:${segment.seconds}`
      if (!byKey.has(key)) {
        byKey.set(key, {
          kind: 'point',
          seconds: segment.seconds,
          display: segment.display,
          raw: segment.value,
        })
      }
      continue
    }
    if (segment.type === 'range') {
      const start = Math.min(segment.startSeconds, segment.endSeconds)
      const end = Math.max(segment.startSeconds, segment.endSeconds)
      const key = `r:${start}-${end}`
      if (!byKey.has(key)) {
        byKey.set(key, {
          kind: 'range',
          startSeconds: start,
          endSeconds: end,
          display: segment.display,
          raw: segment.value,
        })
      }
    }
  }

  const sorted = [...byKey.values()].sort((a, b) => {
    const aStart = a.kind === 'point' ? a.seconds : a.startSeconds
    const bStart = b.kind === 'point' ? b.seconds : b.startSeconds
    return aStart - bStart
  })

  let rangeColorIndex = 0
  return sorted.map((item) => {
    if (item.kind !== 'range') return item
    const withColor = { ...item, colorIndex: rangeColorIndex }
    rangeColorIndex += 1
    return withColor
  })
}

/**
 * @param {number} seconds
 * @param {number} duration
 */
export function timestampPercent(seconds, duration) {
  const dur = Number(duration)
  if (!Number.isFinite(dur) || dur <= 0) return 0
  const pos = Math.max(0, Number(seconds) || 0)
  return Math.min(100, (pos / dur) * 100)
}

/**
 * 已按「區段起點」、尚未寫入備註時，進度條上的動態預覽（區段迄點跟隨播放位置）。
 *
 * @param {number | null | undefined} startSeconds
 * @param {number} currentSeconds
 * @param {number} duration
 * @param {number} [colorIndex=0]
 * @returns {{ kind: 'range', startSeconds: number, endSeconds: number, colorIndex: number, draft: true } | null}
 */
export function resolvePendingRangeDraft(startSeconds, currentSeconds, duration, colorIndex = 0) {
  if (startSeconds == null || !Number.isFinite(startSeconds)) return null
  const dur = Number(duration)
  if (!Number.isFinite(dur) || dur <= 0) return null
  const start = Math.max(0, Math.min(startSeconds, dur))
  const current = Math.max(0, Math.min(Number(currentSeconds) || 0, dur))
  const end = Math.max(start, current)
  return {
    kind: 'range',
    startSeconds: start,
    endSeconds: end,
    colorIndex,
    draft: true,
  }
}

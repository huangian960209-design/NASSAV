export const REEL_CLIP_RATIO_MIN = 0.2
export const REEL_CLIP_RATIO_MAX = 0.92
export const REEL_CLIP_COUNT = 7

/**
 * 每段精華的起點在片長 20% 到 92% 之間隨機。
 *
 * @param {number} [count]
 * @param {() => number} [random]
 */
export function randomReelClipRatios(
  count = REEL_CLIP_COUNT,
  random = Math.random
) {
  const clips = Math.max(0, Number(count) || 0)
  const span = REEL_CLIP_RATIO_MAX - REEL_CLIP_RATIO_MIN
  return Array.from({ length: clips }, () => REEL_CLIP_RATIO_MIN + random() * span)
}

/**
 * 精華整段都落在片長 20% 到 92% 之內。片段比這個區間長時，縮成整個區間。
 *
 * @param {number} duration
 * @param {number} segmentSeconds
 */
export function reelHighlightWindow(duration, segmentSeconds) {
  const total = Number(duration) || 0
  const windowStart = total * REEL_CLIP_RATIO_MIN
  const windowEnd = total * REEL_CLIP_RATIO_MAX
  const windowLength = Math.max(0, windowEnd - windowStart)
  const requested = Math.max(0, Number(segmentSeconds) || 0)
  const length = windowLength > 0 ? Math.min(requested || windowLength, windowLength) : 0
  return { windowStart, windowEnd, length }
}

/**
 * 同一部的精華起點彼此至少隔一個片段，而且每段的結尾不超過 92%。
 *
 * @param {number} [count]
 * @param {number} [duration]
 * @param {number} [segmentSeconds]
 * @param {() => number} [random]
 */
export function spacedReelClipRatios(
  count = REEL_CLIP_COUNT,
  duration = 0,
  segmentSeconds = 0,
  random = Math.random
) {
  const total = Number(duration) || 0
  const wanted = Math.max(1, Number(count) || 1)
  const { windowStart, windowEnd, length } = reelHighlightWindow(total, segmentSeconds)
  if (!(total > 0) || !(length > 0) || !(windowEnd > windowStart)) return []
  const maxStart = windowEnd - length
  if (!(maxStart > windowStart)) return [windowStart / total]
  const room = maxStart - windowStart
  const clips = Math.min(wanted, Math.floor(room / length) + 1)
  if (clips <= 1) return [windowStart / total]
  const stride = room / (clips - 1)
  const slack = Math.max(0, stride - length)
  return Array.from({ length: clips }, (_, index) => {
    const jitter = index === clips - 1 || slack === 0 ? 0 : random() * slack
    const start = Math.min(maxStart, windowStart + index * stride + jitter)
    return start / total
  })
}

/**
 * 播放時再依實際片長把精華夾回 20% 到 92%。
 *
 * @param {{ clipStart?: number, clipEnd?: number, duration?: number } | null | undefined} item
 * @param {number} mediaDuration
 * @param {number} [fallbackSeconds]
 */
export function highlightClipBounds(item, mediaDuration, fallbackSeconds = 0) {
  const storedDuration = Number(item?.duration) || 0
  const media = Number(mediaDuration) || storedDuration
  const requested =
    Math.max(0, Number(item?.clipEnd) - Number(item?.clipStart)) || Number(fallbackSeconds) || 0
  const { windowStart, windowEnd, length } = reelHighlightWindow(media, requested)
  if (!(media > 0) || !(length > 0) || !(windowEnd > windowStart)) {
    const start = Math.max(0, Number(item?.clipStart) || 0)
    return { start, end: start + requested }
  }
  const ratio = Number(item?.clipRatio)
  let start = Number(item?.clipStart)
  if (Number.isFinite(ratio)) start = ratio * media
  else if (!Number.isFinite(start)) start = windowStart
  else if (storedDuration > 0 && Math.abs(storedDuration - media) > 0.5) {
    start = (start / storedDuration) * media
  }
  start = Math.min(Math.max(start, windowStart), windowEnd - length)
  return { start, end: start + length }
}

function shuffleItems(list, random) {
  const copy = list.slice()
  for (let index = copy.length - 1; index > 0; index -= 1) {
    const swap = Math.floor(random() * (index + 1))
    const current = copy[index]
    copy[index] = copy[swap]
    copy[swap] = current
  }
  return copy
}

/**
 * 每部影片先各播一段，再進入下一段，避免同一部的不同片段黏在一起。
 *
 * @param {Array<{ avid?: string }>} clips
 * @param {() => number} [random]
 */
export function spreadReelClips(clips, random = Math.random) {
  const groups = new Map()
  const order = []
  for (const clip of Array.isArray(clips) ? clips : []) {
    const avid = String(clip?.avid || '')
    if (!groups.has(avid)) {
      groups.set(avid, [])
      order.push(avid)
    }
    groups.get(avid).push(clip)
  }
  const buckets = shuffleItems(order, random).map((avid) =>
    shuffleItems(groups.get(avid), random)
  )
  const spread = []
  let pending = buckets.filter((bucket) => bucket.length)
  while (pending.length) {
    const nextRound = []
    for (const bucket of pending) {
      spread.push(bucket.shift())
      if (bucket.length) nextRound.push(bucket)
    }
    pending = nextRound
  }
  return spread
}
export const REEL_PAGE_SIZE = 20
export const REEL_LOOKAHEAD_SECONDS = 60
export const REEL_UPCOMING_COUNT = 1

/**
 * @param {{ avid?: string, clipStart?: number } | null | undefined} clip
 * @returns {string}
 */
export function reelClipKey(clip) {
  if (!clip?.avid) return ''
  const start = Number(clip.clipStart) || 0
  const mark = start > 0 ? start : Number(clip.clipRatio) || 0
  if (!clip.queueId) return `${clip.avid}-${mark}`
  return `${clip.queueId}:${clip.avid}-${mark}:${clip.clipIndex ?? 0}`
}

export function reelActorCards(resource) {
  const raw = Array.isArray(resource?.actor_cards)
    ? resource.actor_cards
    : Array.isArray(resource?.actorCards)
      ? resource.actorCards
      : []
  const cards = []
  for (const actor of raw) {
    const id = Number(actor?.id)
    const name = String(actor?.name || '').trim()
    if (!Number.isInteger(id) || id <= 0 || !name) continue
    cards.push({
      id,
      name,
      name_zh: String(actor?.name_zh || actor?.nameZh || '').trim(),
      hasAvatar: Boolean(actor?.has_avatar || actor?.hasAvatar),
    })
  }
  return cards
}

/**
 * 劇院清單只留字幕與片段時間，避免把整筆資源複製到每一段精華。
 *
 * @param {Record<string, unknown>} resource
 * @param {number} seconds
 * @param {number[]} [ratios]
 */
export function clipsFromResource(resource, seconds, ratios) {
  const duration = Number(resource?.duration) || 0
  const length = Math.max(0, Number(seconds) || 0)
  const avid = String(resource?.avid || '').trim()
  const titles = {
    avid,
    original_title: resource?.original_title || '',
    source_title: resource?.source_title || '',
    translated_title: resource?.translated_title || '',
    duration,
    highlightWindow: true,
    actorCards: reelActorCards(resource),
  }
  if (!(length > 0)) {
    return [
      {
        ...titles,
        highlightWindow: false,
        clipWhole: true,
        clipRatio: 0,
        clipStart: 0,
        clipEnd: 0,
        clipIndex: 0,
        clipCount: 1,
      },
    ]
  }
  const chosen =
    ratios ||
    (duration > 0
      ? spacedReelClipRatios(REEL_CLIP_COUNT, duration, length)
      : randomReelClipRatios(REEL_CLIP_COUNT))
  const { length: clipLength } = reelHighlightWindow(duration, length)
  const segments = chosen
    .map((ratio) => {
      const numericRatio = Number(ratio)
      if (!Number.isFinite(numericRatio)) return null
      if (!(duration > 0)) {
        return { clipRatio: numericRatio, start: 0, end: 0 }
      }
      const bounds = highlightClipBounds(
        {
          duration,
          clipRatio: numericRatio,
          clipStart: duration * numericRatio,
          clipEnd: duration * numericRatio + clipLength,
        },
        duration,
        clipLength
      )
      if (!(bounds.end > bounds.start)) return null
      return { clipRatio: numericRatio, start: bounds.start, end: bounds.end }
    })
    .filter(Boolean)
  return segments.map((segment, index) => ({
    ...titles,
    clipRatio: segment.clipRatio,
    clipStart: segment.start,
    clipEnd: segment.end,
    clipIndex: index,
    clipCount: segments.length,
  }))
}

/**
 * @param {unknown[]} resources
 * @param {number} [size]
 */
export function chunkResources(resources, size = REEL_PAGE_SIZE) {
  const list = Array.isArray(resources) ? resources : []
  const step = Math.max(1, Number(size) || REEL_PAGE_SIZE)
  const chunks = []
  for (let index = 0; index < list.length; index += step) {
    chunks.push(list.slice(index, index + step))
  }
  return chunks
}

/**
 * 新的一頁與尚未播放的尾端交替插入，避免整頁同一批下載時間黏在一起。
 *
 * @param {unknown[]} existingTail
 * @param {unknown[]} incoming
 */
export function interleaveClips(existingTail, incoming) {
  const merged = []
  const count = Math.max(existingTail.length, incoming.length)
  for (let index = 0; index < count; index += 1) {
    if (index < incoming.length) merged.push(incoming[index])
    if (index < existingTail.length) merged.push(existingTail[index])
  }
  return merged
}

/**
 * 依序播放的清單：有區段的收藏播該段，沒有區段的播整部，順序與清單相同。
 *
 * @param {Array<Record<string, unknown>> | null | undefined} items
 */
export function clipsFromOrderedQueue(items) {
  if (!Array.isArray(items)) return []
  const clips = []
  for (const item of items) {
    if (!item || typeof item !== 'object') continue
    const avid = String(item.avid || '').trim()
    if (!avid) continue
    if (item.hasVideo === false || item.has_video === false) continue
    const rawSegments = Array.isArray(item.presetSegments)
      ? item.presetSegments
      : Array.isArray(item.segments)
        ? item.segments
        : []
    const segments = rawSegments
      .map((segment) => {
        const start = Number(segment?.startSeconds)
        const end = Number(segment?.endSeconds)
        if (!Number.isFinite(start) || !Number.isFinite(end) || !(end > start)) return null
        return { start, end }
      })
      .filter(Boolean)
    const title = typeof item.title === 'string' ? item.title : ''
    const xMatch = avid.match(/^x:(\d+)$/i)
    const xVideoId = xMatch ? Number(xMatch[1]) : 0
    const base = {
      avid,
      queueId: item.id || '',
      translated_title: title,
      original_title: title,
      source_title: title,
      duration: 0,
      actorCards: reelActorCards(item),
      ...(xVideoId ? { mediaKind: 'x', xVideoId, title } : {}),
    }
    if (!segments.length) {
      clips.push({
        ...base,
        clipStart: 0,
        clipEnd: 0,
        clipWhole: true,
        clipIndex: 0,
        clipCount: 1,
      })
      continue
    }
    segments.forEach((segment, index) => {
      clips.push({
        ...base,
        clipStart: segment.start,
        clipEnd: segment.end,
        clipWhole: false,
        clipIndex: index,
        clipCount: segments.length,
      })
    })
  }
  return clips
}

/**
 * 收藏要用的片段。清單上已有起迄就用它；還沒有時，等實際片長出來再用正在播的區間。
 *
 * @param {{ avid?: string, clipStart?: number, clipEnd?: number, duration?: number } | null | undefined} item
 * @param {{ start?: number, end?: number } | null | undefined} playbackWindow
 * @param {number} [mediaDuration]
 * @returns {{ clipStart: number, clipEnd: number } | null}
 */
export function collectableClipRange(item, playbackWindow, mediaDuration = 0) {
  const storedStart = Number(item?.clipStart)
  const storedEnd = Number(item?.clipEnd)
  if (Number.isFinite(storedStart) && Number.isFinite(storedEnd) && storedEnd > storedStart) {
    return { clipStart: storedStart, clipEnd: storedEnd }
  }
  const media = Number(mediaDuration) || Number(item?.duration) || 0
  if (!(media > 0)) return null
  const start = Number(playbackWindow?.start)
  const end = Number(playbackWindow?.end)
  if (Number.isFinite(start) && Number.isFinite(end) && end > start) {
    return { clipStart: start, clipEnd: end }
  }
  return null
}

/**
 * @param {string | null | undefined} avid
 * @param {{ clipStart: number, clipEnd: number } | null | undefined} range
 */
export function collectableClipKey(avid, range) {
  if (!avid || !range) return ''
  return `${avid}:${range.clipStart.toFixed(3)}:${range.clipEnd.toFixed(3)}`
}

function separateNextClip(current, clips) {
  if (clips.length < 2) return clips
  const avid = String(current?.avid || '')
  if (!avid || String(clips[0]?.avid || '') !== avid) return clips
  const swap = clips.findIndex((clip) => String(clip?.avid || '') !== avid)
  if (swap <= 0) return clips
  const next = clips.slice()
  const [picked] = next.splice(swap, 1)
  next.unshift(picked)
  return next
}

/**
 * 目前這段（含已經滑過的前綴）保持原位。後面先換下一部，再播同一部的下一段。
 *
 * @param {Array<{ avid?: string, clipStart?: number }>} existing
 * @param {Array<{ avid?: string, clipStart?: number }>} incoming
 * @param {number} currentIndex
 * @param {() => number} [random]
 */
export function absorbReelClips(existing, incoming, currentIndex, random = Math.random) {
  const seen = new Set(existing.map((clip) => reelClipKey(clip)))
  const fresh = []
  for (const clip of incoming) {
    const key = reelClipKey(clip)
    if (!key || seen.has(key)) continue
    seen.add(key)
    fresh.push(clip)
  }
  if (!fresh.length) return existing
  const headCount = Math.min(existing.length, Math.max(0, currentIndex) + 1)
  const head = existing.slice(0, headCount)
  const tail = existing.slice(headCount)
  const upcoming = separateNextClip(
    head[head.length - 1],
    spreadReelClips(tail.concat(fresh), random)
  )
  return head.concat(upcoming)
}

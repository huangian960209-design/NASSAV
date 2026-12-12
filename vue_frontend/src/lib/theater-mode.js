/** Helpers for simplified playback queue / theater mode. */

export const PLAYBACK_QUEUE_STORAGE_KEY = 'nassav:playback-queue:v1'

export const THEATER_LAYOUT_SINGLE = 'single'
export const THEATER_LAYOUT_QUAD = 'quad'
export const QUAD_SLOT_COUNT = 4

/**
 * @param {Array<{ hasVideo?: boolean }>} items
 * @returns {number[]}
 */
export function listPlayableQueueIndices(items) {
  if (!Array.isArray(items)) return []
  const indices = []
  for (let index = 0; index < items.length; index += 1) {
    if (items[index]?.hasVideo) indices.push(index)
  }
  return indices
}

/**
 * 從佇列中挑選最多四個不重複、可播放的索引填滿四格。
 * @param {Array<{ hasVideo?: boolean }>} items
 * @param {number} [startIndex]
 * @returns {number[]}
 */
export function buildInitialQuadSlotIndices(items, startIndex = 0) {
  const slots = Array.from({ length: QUAD_SLOT_COUNT }, () => -1)
  const playable = listPlayableQueueIndices(items)
  if (!playable.length) return slots

  const start = Math.max(0, Number(startIndex) || 0)
  let startPos = playable.findIndex((index) => index >= start)
  if (startPos < 0) startPos = 0

  const used = new Set()
  for (let slot = 0; slot < QUAD_SLOT_COUNT; slot += 1) {
    for (let offset = 0; offset < playable.length; offset += 1) {
      const candidate = playable[(startPos + slot + offset) % playable.length]
      if (used.has(candidate)) continue
      slots[slot] = candidate
      used.add(candidate)
      break
    }
  }
  return slots
}

/**
 * @param {number[]} slots
 * @param {number} itemLength
 * @returns {number[]}
 */
export function reconcileQuadSlotIndices(slots, itemLength) {
  const length = Math.max(0, Number(itemLength) || 0)
  const next = Array.from({ length: QUAD_SLOT_COUNT }, (_, slot) => {
    const index = Number(slots?.[slot])
    if (!Number.isInteger(index) || index < 0 || index >= length) return -1
    return index
  })
  const seen = new Set()
  return next.map((index) => {
    if (index < 0) return -1
    if (seen.has(index)) return -1
    seen.add(index)
    return index
  })
}

/**
 * @param {Record<string, unknown>} input
 * @returns {{ id: string, avid: string, title: string, hasVideo: boolean } | null}
 */
export function normalizeQueueItem(input) {
  const avid = String(input?.avid || '')
    .trim()
    .toUpperCase()
  if (!avid) return null

  const title =
    String(
      input?.title ||
        input?.translated_title ||
        input?.source_title ||
        input?.original_title ||
        avid
    ).trim() || avid

  const hasVideo = Boolean(
    input?.hasVideo ?? input?.has_video ?? input?.file_exists ?? false
  )

  const id =
    typeof input?.id === 'string' && input.id
      ? input.id
      : `${avid}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`

  return { id, avid, title, hasVideo }
}

/** 本機持久化僅保留「尚未收藏儲存」的即時佇列欄位（不含自訂區段） */
export function snapshotLiveQueueItemForPersistence(item) {
  return normalizeQueueItem(item)
}

/**
 * @param {Array<{ hasVideo?: boolean }>} items
 * @param {number} startIndex
 * @returns {number}
 */
export function findNextPlayableIndex(items, startIndex) {
  if (!Array.isArray(items) || items.length === 0) return -1
  const start = Math.max(0, Number(startIndex) || 0)
  for (let index = start; index < items.length; index += 1) {
    if (items[index]?.hasVideo) return index
  }
  return -1
}

/**
 * @param {Array<{ id: string }>} items
 * @param {number} fromIndex
 * @param {number} toIndex
 * @returns {Array<{ id: string }>}
 */
export function reorderQueueItems(items, fromIndex, toIndex) {
  const list = [...items]
  const from = Number(fromIndex)
  const to = Number(toIndex)
  if (
    from < 0 ||
    from >= list.length ||
    to < 0 ||
    to >= list.length ||
    from === to
  ) {
    return list
  }
  const [moved] = list.splice(from, 1)
  list.splice(to, 0, moved)
  return list
}

/**
 * @param {number} currentIndex
 * @param {number} fromIndex
 * @param {number} toIndex
 * @param {number} length
 */
export function resolveIndexAfterReorder(currentIndex, fromIndex, toIndex, length) {
  if (currentIndex < 0 || currentIndex >= length) return currentIndex
  if (currentIndex === fromIndex) return toIndex
  if (fromIndex < toIndex && currentIndex > fromIndex && currentIndex <= toIndex) {
    return currentIndex - 1
  }
  if (fromIndex > toIndex && currentIndex >= toIndex && currentIndex < fromIndex) {
    return currentIndex + 1
  }
  return currentIndex
}

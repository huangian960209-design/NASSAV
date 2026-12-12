/** @typedef {{ id: string, avid: string, title: string, hasVideo: boolean, segments?: PresetSegment[] }} SavedQueueItemSnapshot */
/** @typedef {{ startSeconds: number, endSeconds: number, display?: string }} PresetSegment */

import { formatSecondsToBracketRangeTimestamp, formatTimestampForCopy, parseTimestampToSeconds } from './timestamps.js'
import { normalizeQueueItem } from './theater-mode.js'

export const SAVED_PLAYBACK_QUEUES_STORAGE_KEY = 'nassav:saved-playback-queues:v1'

/**
 * @typedef {{
 *   id: string,
 *   name: string,
 *   createdAt: string,
 *   updatedAt: string,
 *   items: SavedQueueItemSnapshot[],
 *   settings: {
 *     autoPlayNext: boolean,
 *     skipOnFailure: boolean,
 *     playSegmentsOnly: boolean,
 *     randomSegmentPlayback: boolean,
 *   },
 * }} SavedPlaybackQueue
 */

/**
 * @param {unknown} seg
 * @returns {PresetSegment | null}
 */
export function normalizePresetSegment(seg) {
  if (!seg || typeof seg !== 'object') return null
  const start = Number(seg.startSeconds)
  const end = Number(seg.endSeconds)
  if (!Number.isFinite(start) || !Number.isFinite(end)) return null
  const startSeconds = Math.max(0, start)
  const endSeconds = Math.max(startSeconds, end)
  if (endSeconds <= startSeconds) return null
  const display =
    typeof seg.display === 'string' && seg.display
      ? seg.display
      : formatPresetSegmentDisplay(startSeconds, endSeconds)
  return { startSeconds, endSeconds, display }
}

/**
 * @param {unknown} list
 * @returns {PresetSegment[]}
 */
export function normalizePresetSegments(list) {
  if (!Array.isArray(list)) return []
  return list.map(normalizePresetSegment).filter(Boolean)
}

/**
 * @param {unknown} entry
 * @returns {PresetSegment[]}
 */
export function extractPresetSegmentsFromItem(entry) {
  return normalizePresetSegments(
    entry?.segments ?? entry?.presetSegments ?? entry?.preset_segments
  )
}

/**
 * @param {unknown} raw
 * @returns {{ list: unknown[], migrated: boolean }}
 */
export function migrateSavedPlaybackQueuesRaw(raw) {
  if (!Array.isArray(raw)) return { list: [], migrated: false }
  let migrated = false
  const list = raw.map((preset) => {
    if (!preset || typeof preset !== 'object') return preset
    if (!Array.isArray(preset.items)) return preset
    const items = preset.items.map((item) => {
      if (!item || typeof item !== 'object') return item
      const segments = extractPresetSegmentsFromItem(item)
      const hadOnlyLegacy =
        !Array.isArray(item.segments) || !item.segments.length
      if (segments.length && hadOnlyLegacy) migrated = true
      return { ...item, segments }
    })
    return { ...preset, items }
  })
  return { list, migrated }
}

export function formatPresetSegmentDisplay(startSeconds, endSeconds) {
  return formatTimestampForCopy(
    formatSecondsToBracketRangeTimestamp(startSeconds, endSeconds)
  )
}

/**
 * @param {string} startLabel
 * @param {string} endLabel
 * @returns {PresetSegment | null}
 */
export function presetSegmentFromLabels(startLabel, endLabel) {
  const startSeconds = parseTimestampToSeconds(String(startLabel || '').trim())
  const endSeconds = parseTimestampToSeconds(String(endLabel || '').trim())
  return normalizePresetSegment({ startSeconds, endSeconds })
}

/**
 * 從起點加上自由輸入的持續秒數，組成一個區段。片長已知時終點不會超過影片結尾。
 *
 * @param {number} startSeconds
 * @param {number} durationSeconds
 * @param {number} [mediaDuration]
 * @returns {PresetSegment | null}
 */
export function segmentFromDurationSeconds(startSeconds, durationSeconds, mediaDuration) {
  const start = Number(startSeconds)
  const span = Number(durationSeconds)
  if (!Number.isFinite(start) || !Number.isFinite(span) || span <= 0) return null
  let end = Math.max(0, start) + span
  const dur = Number(mediaDuration)
  if (Number.isFinite(dur) && dur > 0) end = Math.min(end, dur)
  return normalizePresetSegment({ startSeconds: start, endSeconds: end })
}

/**
 * @param {unknown} entry
 * @returns {SavedQueueItemSnapshot | null}
 */
export function normalizeSavedQueueItem(entry) {
  const base = normalizeQueueItem(entry)
  if (!base) return null
  const segments = extractPresetSegmentsFromItem(entry)
  return { ...base, segments }
}

/**
 * 將收藏佇列的自訂區段合併回即時佇列項目（依 AVID 對應）。
 *
 * @param {Array<Record<string, unknown>>} liveItems
 * @param {Array<Record<string, unknown>>} presetItems
 * @returns {Array<Record<string, unknown>>}
 */
export function mergePresetSegmentsOntoQueueItems(liveItems, presetItems) {
  if (!Array.isArray(liveItems) || !Array.isArray(presetItems)) return liveItems || []

  const findPresetItem = (live) => {
    const avid = String(live?.avid || '')
      .trim()
      .toUpperCase()
    if (!avid) return null
    return (
      presetItems.find(
        (item) =>
          String(item?.avid || '')
            .trim()
            .toUpperCase() === avid
      ) || null
    )
  }

  return liveItems.map((live, index) => {
    const presetItem = findPresetItem(live) || presetItems[index]
    if (!presetItem) return live
    const segments = extractPresetSegmentsFromItem(presetItem)
    const fallback = extractPresetSegmentsFromItem(live)
    const merged = segments.length ? segments : fallback
    if (!merged.length) return live
    return {
      ...live,
      presetSegments: merged.map((seg) => ({ ...seg })),
    }
  })
}

/**
 * @param {unknown} entry
 * @returns {({ presetSegments: PresetSegment[] } & import('./theater-mode.js').normalizeQueueItem) | ReturnType<typeof normalizeQueueItem>}
 */
export function liveQueueItemFromSavedPresetItem(entry) {
  const saved = normalizeSavedQueueItem(entry)
  if (!saved) return null
  const { segments, ...rest } = saved
  if (segments.length) {
    return { ...rest, presetSegments: segments }
  }
  return rest
}

/**
 * @param {unknown} item
 * @returns {SavedQueueItemSnapshot | null}
 */
export function snapshotLiveQueueItemForPreset(item) {
  const saved = normalizeSavedQueueItem(item)
  return saved
}

/**
 * @param {PresetSegment[]} segments
 */
export function presetSegmentsToRangeMarkers(segments) {
  return normalizePresetSegments(segments).map((seg, index) => ({
    kind: 'range',
    startSeconds: seg.startSeconds,
    endSeconds: seg.endSeconds,
    display: seg.display || formatPresetSegmentDisplay(seg.startSeconds, seg.endSeconds),
    colorIndex: index % 4,
    segmentIndex: index,
  }))
}

/**
 * @param {SavedPlaybackQueue} preset
 */
export function savedPresetHasCustomSegments(preset) {
  return (preset?.items || []).some((item) => (item.segments?.length || 0) > 0)
}

/**
 * 收藏佇列在清單與劇院選單上的簡短說明。
 * @param {SavedPlaybackQueue | null | undefined} preset
 * @returns {string}
 */
export function savedQueuePresetSummary(preset) {
  const tags = []
  if (savedPresetHasCustomSegments(preset)) tags.push('自訂區段')
  if (preset?.settings?.playSegmentsOnly) tags.push('只播區段')
  if (preset?.settings?.randomSegmentPlayback) tags.push('隨機區段')
  if (preset?.settings?.autoPlayNext === false) tags.push('不連播')
  return tags.join(' · ')
}

/**
 * @returns {SavedPlaybackQueue[]}
 */
export function loadSavedPlaybackQueues() {
  if (typeof localStorage === 'undefined') return []
  try {
    const raw = localStorage.getItem(SAVED_PLAYBACK_QUEUES_STORAGE_KEY)
    if (!raw) return []
    const parsed = JSON.parse(raw)
    if (!Array.isArray(parsed)) return []
    return parsed.map((entry) => normalizeSavedPlaybackQueue(entry)).filter(Boolean)
  } catch {
    return []
  }
}

/**
 * @param {SavedPlaybackQueue[]} list
 */
export function persistSavedPlaybackQueues(list) {
  if (typeof localStorage === 'undefined') return
  localStorage.setItem(SAVED_PLAYBACK_QUEUES_STORAGE_KEY, JSON.stringify(list))
}

/**
 * @param {unknown} entry
 * @returns {SavedPlaybackQueue | null}
 */
export function normalizeSavedPlaybackQueue(entry) {
  if (!entry || typeof entry !== 'object') return null
  const name = String(entry.name || '').trim()
  if (!name) return null
  const id = typeof entry.id === 'string' && entry.id ? entry.id : createSavedQueueId()
  const items = Array.isArray(entry.items)
    ? entry.items.map((item) => normalizeSavedQueueItem(item)).filter(Boolean)
    : []
  if (!items.length) return null
  const settings = normalizeSavedQueueSettings(entry.settings)
  const createdAt =
    typeof entry.createdAt === 'string' && entry.createdAt ? entry.createdAt : new Date().toISOString()
  const updatedAt =
    typeof entry.updatedAt === 'string' && entry.updatedAt ? entry.updatedAt : createdAt
  return { id, name, createdAt, updatedAt, items, settings }
}

/**
 * @param {unknown} settings
 */
export function normalizeSavedQueueSettings(settings) {
  const src = settings && typeof settings === 'object' ? settings : {}
  return {
    autoPlayNext: typeof src.autoPlayNext === 'boolean' ? src.autoPlayNext : true,
    skipOnFailure: typeof src.skipOnFailure === 'boolean' ? src.skipOnFailure : true,
    playSegmentsOnly:
      typeof src.playSegmentsOnly === 'boolean' ? src.playSegmentsOnly : false,
    randomSegmentPlayback:
      typeof src.randomSegmentPlayback === 'boolean' ? src.randomSegmentPlayback : false,
  }
}

export function createSavedQueueId() {
  return `sq-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`
}

/**
 * @param {{
 *   name: string,
 *   items: SavedQueueItemSnapshot[],
 *   settings: SavedPlaybackQueue['settings'],
 *   id?: string,
 *   createdAt?: string,
 * }} input
 * @returns {SavedPlaybackQueue | null}
 */
export function buildSavedPlaybackQueue(input) {
  const name = String(input?.name || '').trim()
  if (!name) return null
  const items = (input.items || []).map((item) => normalizeSavedQueueItem(item)).filter(Boolean)
  if (!items.length) return null
  const now = new Date().toISOString()
  return {
    id: input.id || createSavedQueueId(),
    name,
    createdAt: input.createdAt || now,
    updatedAt: now,
    items,
    settings: normalizeSavedQueueSettings(input.settings),
  }
}

/**
 * @param {SavedPlaybackQueue[]} list
 * @param {SavedPlaybackQueue} preset
 * @returns {SavedPlaybackQueue[]}
 */
export function upsertSavedPlaybackQueue(list, preset) {
  const idx = list.findIndex((item) => item.id === preset.id)
  const next = [...list]
  if (idx >= 0) {
    next[idx] = { ...preset, createdAt: list[idx].createdAt, updatedAt: new Date().toISOString() }
  } else {
    next.unshift(preset)
  }
  return next
}

/**
 * @param {SavedPlaybackQueue[]} current
 * @param {unknown[]} imported
 * @returns {SavedPlaybackQueue[]}
 */
export function mergeImportedSavedPlaybackQueues(current, imported) {
  let next = [...current]
  for (const entry of imported) {
    const normalized = normalizeSavedPlaybackQueue(entry)
    if (normalized) {
      next = upsertSavedPlaybackQueue(next, normalized)
    }
  }
  return next
}

/**
 * @param {SavedPlaybackQueue[]} list
 * @param {string} id
 * @returns {SavedPlaybackQueue[]}
 */
export function removeSavedPlaybackQueue(list, id) {
  return list.filter((item) => item.id !== id)
}

/**
 * @param {SavedPlaybackQueue[]} list
 * @param {string} id
 * @returns {SavedPlaybackQueue | null}
 */
export function findSavedPlaybackQueue(list, id) {
  const found = list.find((item) => item.id === id)
  return found ? normalizeSavedPlaybackQueue(found) : null
}

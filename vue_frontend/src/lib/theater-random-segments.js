/** @typedef {import('./note-range-playback.js').NoteRangeMarker} NoteRangeMarker */

import { resolveTheaterSegmentRanges } from './note-range-playback.js'

/** 超過兩個區間（至少 3 個）才啟用隨機切換 */
export const THEATER_RANDOM_SEGMENT_MIN_COUNT = 3

/**
 * @typedef {{
 *   queueIndex: number,
 *   segmentIndex: number,
 *   marker: NoteRangeMarker,
 * }} TheaterRandomSegmentEntry
 */

/**
 * @param {Array<{ hasVideo?: boolean, presetSegments?: { startSeconds: number, endSeconds: number }[] }>} items
 * @param {Map<string, NoteRangeMarker[]> | Record<string, NoteRangeMarker[]>} noteMarkersByAvid
 * @param {boolean} playSegmentsOnly
 * @returns {TheaterRandomSegmentEntry[]}
 */
export function buildTheaterRandomSegmentPool(items, noteMarkersByAvid, playSegmentsOnly) {
  if (!Array.isArray(items) || !items.length) return []

  const lookup =
    noteMarkersByAvid instanceof Map
      ? (avid) => noteMarkersByAvid.get(avid) || []
      : (avid) => noteMarkersByAvid[avid] || []

  /** @type {TheaterRandomSegmentEntry[]} */
  const pool = []

  for (let queueIndex = 0; queueIndex < items.length; queueIndex += 1) {
    const item = items[queueIndex]
    if (!item?.hasVideo) continue
    const avid = String(item.avid || '').trim().toUpperCase()
    const noteMarkers = avid ? lookup(avid) : []
    const ranges = resolveTheaterSegmentRanges({
      presetSegments: item.presetSegments,
      playSegmentsOnly,
      noteMarkers,
    })
    if (!ranges?.length) continue
    ranges.forEach((marker, segmentIndex) => {
      pool.push({ queueIndex, segmentIndex, marker })
    })
  }

  return pool
}

/**
 * @param {TheaterRandomSegmentEntry[]} pool
 * @param {TheaterRandomSegmentEntry | null | undefined} [exclude] 上一段（避免連續同一部）
 * @returns {TheaterRandomSegmentEntry | null}
 */
export function pickRandomTheaterSegment(pool, exclude) {
  if (!Array.isArray(pool) || !pool.length) return null
  if (pool.length === 1) return pool[0]

  const sameEntry = (a, b) =>
    a &&
    b &&
    a.queueIndex === b.queueIndex &&
    a.segmentIndex === b.segmentIndex

  let candidates = pool

  if (exclude) {
    const otherVideos = pool.filter((entry) => entry.queueIndex !== exclude.queueIndex)
    if (otherVideos.length) {
      candidates = otherVideos
    }
  }

  if (exclude && candidates.length > 1) {
    const notExactRepeat = candidates.filter((entry) => !sameEntry(entry, exclude))
    if (notExactRepeat.length) candidates = notExactRepeat
  }

  const index = Math.floor(Math.random() * candidates.length)
  return candidates[index] || null
}

/**
 * @param {TheaterRandomSegmentEntry[]} pool
 * @returns {boolean}
 */
export function canUseTheaterRandomSegments(pool) {
  return Array.isArray(pool) && pool.length >= THEATER_RANDOM_SEGMENT_MIN_COUNT
}

/**
 * @param {TheaterRandomSegmentEntry | null | undefined} a
 * @param {TheaterRandomSegmentEntry | null | undefined} b
 */
export function theaterRandomSegmentEntriesMatch(a, b) {
  return Boolean(
    a &&
      b &&
      a.queueIndex === b.queueIndex &&
      a.segmentIndex === b.segmentIndex
  )
}


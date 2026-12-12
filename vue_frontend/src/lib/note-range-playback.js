/** @typedef {{ kind: 'range', startSeconds: number, endSeconds: number, display?: string }} NoteRangeMarker */

import { presetSegmentsToRangeMarkers } from './saved-playback-queues.js'

export const NOTE_RANGE_END_TOLERANCE_SECONDS = 0.12
/** 區段結束前幾秒觸發預載（隨機跨片） */
export const SEGMENT_NEAR_END_PRELOAD_SECONDS = 2.5

/**
 * 預載快切時是否已在區段起點附近且仍在區段內（才略過 seek）。
 *
 * @param {HTMLVideoElement | null | undefined} video
 * @param {NoteRangeMarker} marker
 * @param {number} [toleranceSeconds]
 */
export function isVideoTimeWithinRandomSegmentStart(video, marker, toleranceSeconds = 0.35) {
  if (!video || !marker) return false
  const start = Math.max(0, Number(marker.startSeconds) || 0)
  const end = Math.max(start, Number(marker.endSeconds) || 0)
  const endThreshold = end - NOTE_RANGE_END_TOLERANCE_SECONDS
  const t = video.currentTime
  return Math.abs(t - start) <= toleranceSeconds && t >= start - 0.05 && t < endThreshold
}

/**
 * 單屏／四格劇院：決定是否以區段模式播放（收藏自訂區段優先於備註）。
 *
 * @param {{
 *   presetSegments?: { startSeconds: number, endSeconds: number }[],
 *   playSegmentsOnly?: boolean,
 *   noteMarkers?: NoteRangeMarker[],
 * }} params
 * @returns {NoteRangeMarker[] | null}
 */
export function resolveTheaterSegmentRanges({ presetSegments, playSegmentsOnly, noteMarkers }) {
  if (presetSegments?.length) {
    const fromPreset = presetSegmentsToRangeMarkers(presetSegments)
    return fromPreset.length ? fromPreset : null
  }
  if (playSegmentsOnly) {
    const valid = filterValidNoteRanges(noteMarkers)
    return valid.length ? valid : null
  }
  return null
}

/**
 * @param {NoteRangeMarker[]} markers
 * @returns {NoteRangeMarker[]}
 */
export function filterValidNoteRanges(markers) {
  return (markers || []).filter((marker) => {
    if (!marker || marker.kind !== 'range') return false
    const start = Math.max(0, Number(marker.startSeconds) || 0)
    const end = Math.max(start, Number(marker.endSeconds) || 0)
    return end > start
  })
}

/**
 * 依序播放多個區段，略過區段外內容。
 *
 * @param {HTMLVideoElement | null | undefined} video
 * @param {NoteRangeMarker[]} ranges
 * @param {{
 *   onSegmentStart?: (ctx: { marker: NoteRangeMarker, index: number, total: number }) => void,
 *   onSegmentEnd?: (ctx: { marker: NoteRangeMarker, index: number, total: number }) => void,
 *   onSegmentNearEnd?: (ctx: { marker: NoteRangeMarker, index: number, total: number }) => void,
 *   onAllRangesFinished?: (ctx: { ranges: NoteRangeMarker[] }) => void,
 *   onEmpty?: () => void,
 * }} [callbacks]
 * @param {{ skipInitialSeekIfNearStart?: boolean, nearStartToleranceSeconds?: number }} [options]
 * @returns {() => void} detach listener / cancel sequence
 */
export function attachNoteRangePlaybackWatcher(video, ranges, callbacks = {}, options = {}) {
  if (!video) return () => {}

  const validRanges = filterValidNoteRanges(ranges)
  if (!validRanges.length) {
    callbacks.onEmpty?.()
    return () => {}
  }

  let detached = false
  /** @type {((event: Event) => void) | null} */
  let activeHandler = null
  /** @type {((event: Event) => void) | null} */
  let pendingSeekedHandler = null

  const detach = () => {
    if (detached) return
    detached = true
    if (activeHandler) {
      video.removeEventListener('timeupdate', activeHandler)
      activeHandler = null
    }
    if (pendingSeekedHandler) {
      video.removeEventListener('seeked', pendingSeekedHandler)
      pendingSeekedHandler = null
    }
  }

  const playSegmentAt = (index) => {
    if (detached) return
    const marker = validRanges[index]
    const start = Math.max(0, Number(marker.startSeconds) || 0)
    const end = Math.max(start, Number(marker.endSeconds) || 0)
    const endThreshold = end - NOTE_RANGE_END_TOLERANCE_SECONDS

    if (activeHandler) {
      video.removeEventListener('timeupdate', activeHandler)
      activeHandler = null
    }
    if (pendingSeekedHandler) {
      video.removeEventListener('seeked', pendingSeekedHandler)
      pendingSeekedHandler = null
    }

    callbacks.onSegmentStart?.({ marker, index, total: validRanges.length })

    let nearEndNotified = false
    const nearEndAt = Math.max(start, end - SEGMENT_NEAR_END_PRELOAD_SECONDS)
    let segmentEntered = false

    activeHandler = () => {
      const t = video.currentTime
      if (!segmentEntered) {
        if (t >= start - 0.05 && t < endThreshold) {
          segmentEntered = true
        } else if (t >= endThreshold) {
          video.removeEventListener('timeupdate', activeHandler)
          activeHandler = null
          video.pause()
          queueMicrotask(() => playSegmentAt(index))
          return
        } else {
          return
        }
      }

      if (!nearEndNotified && callbacks.onSegmentNearEnd && t >= nearEndAt) {
        nearEndNotified = true
        callbacks.onSegmentNearEnd({ marker, index, total: validRanges.length })
      }
      if (t < endThreshold) return
      video.removeEventListener('timeupdate', activeHandler)
      activeHandler = null
      video.pause()
      video.currentTime = end

      callbacks.onSegmentEnd?.({ marker, index, total: validRanges.length })

      const nextIndex = index + 1
      if (nextIndex < validRanges.length) {
        playSegmentAt(nextIndex)
        return
      }
      callbacks.onAllRangesFinished?.({ ranges: validRanges })
    }

    const nearStartTolerance = Number(options.nearStartToleranceSeconds) || 0.35
    const t0 = video.currentTime
    const skipSeek =
      Boolean(options.skipInitialSeekIfNearStart) &&
      Math.abs(t0 - start) <= nearStartTolerance &&
      t0 < endThreshold

    const attachAndPlay = () => {
      if (detached || activeHandler == null) return
      video.addEventListener('timeupdate', activeHandler)
      video.play().catch(() => {})
    }

    if (skipSeek) {
      attachAndPlay()
      return
    }

    video.pause()
    pendingSeekedHandler = () => {
      if (!pendingSeekedHandler) return
      video.removeEventListener('seeked', pendingSeekedHandler)
      pendingSeekedHandler = null
      attachAndPlay()
    }
    video.addEventListener('seeked', pendingSeekedHandler)
    video.currentTime = start

    // 某些瀏覽器在已位於目標時間時不會派發 seeked。
    queueMicrotask(() => {
      if (!pendingSeekedHandler || video.seeking) return
      pendingSeekedHandler()
    })
  }

  playSegmentAt(0)
  return detach
}

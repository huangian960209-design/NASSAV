/** Client helpers for resume / save playback progress. */

export const PROGRESS_SAVE_INTERVAL_MS = 5000
export const RESUME_MIN_SECONDS = 10
export const RESUME_TAIL_SECONDS = 30

/**
 * @param {number} positionSeconds
 * @param {number} durationSeconds
 */
export function shouldOfferResume(positionSeconds, durationSeconds) {
  const position = Math.floor(Number(positionSeconds) || 0)
  const duration = Math.floor(Number(durationSeconds) || 0)
  if (position < RESUME_MIN_SECONDS) return false
  if (duration > 0 && position >= duration - RESUME_TAIL_SECONDS) return false
  return true
}

/**
 * @param {number | null | undefined} unixSeconds
 */
export function formatLastWatchedLabel(unixSeconds) {
  if (!unixSeconds) return ''
  const date = new Date(Number(unixSeconds) * 1000)
  if (Number.isNaN(date.getTime())) return ''
  return date.toLocaleString('zh-TW', {
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  })
}

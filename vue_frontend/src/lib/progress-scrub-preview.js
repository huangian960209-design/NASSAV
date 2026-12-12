/** 自播放器底緣起算的可 scrub 感應高度（對齊原生 controls 進度條區） */
export const SCRUB_BAND_HEIGHT_PX = 56
/**
 * Chromium 原生進度軌左右內縮。
 * 寬度 < 1441px 時控制列為 small/medium，時間軸 padding 16px，再加上 12px 滑塊半徑，
 * 由實際 seek 結果校準為左側 21.85px、右側 21.4px。
 * 寬度 >= 1441px 時改為 large，左右 padding 各再增加 16px。
 */
export const SCRUB_TRACK_LEFT_INSET_PX = 21.85
export const SCRUB_TRACK_RIGHT_INSET_PX = 21.4
export const NATIVE_TIMELINE_LARGE_MIN_WIDTH_PX = 1441
export const NATIVE_TIMELINE_LARGE_PADDING_EXTRA_PX = 16

/**
 * @param {number} width 播放器 host 寬度（px）
 * @returns {{ left: number, right: number }}
 */
export function scrubTrackInsetsForWidth(width) {
  const extra =
    Number(width) >= NATIVE_TIMELINE_LARGE_MIN_WIDTH_PX
      ? NATIVE_TIMELINE_LARGE_PADDING_EXTRA_PX
      : 0
  return {
    left: SCRUB_TRACK_LEFT_INSET_PX + extra,
    right: SCRUB_TRACK_RIGHT_INSET_PX + extra,
  }
}
export const SCRUB_SEEK_THROTTLE_MS = 120
/** 小於此秒數差距時不重複 seek，避免同一位置反覆解碼。 */
export const SCRUB_MIN_SEEK_DELTA_SECONDS = 0.2
export const SCRUB_PREVIEW_WIDTH_PX = 168
export const SCRUB_PREVIEW_HEIGHT_PX = 94

/**
 * @param {number} clientX
 * @param {number} clientY
 * @param {{ top: number, left: number, width: number, height: number }} hostRect
 * @param {{ leftInset?: number, rightInset?: number, bandHeight?: number }} [options]
 */
export function isPointerInScrubBand(clientX, clientY, hostRect, options = {}) {
  const leftInset = options.leftInset ?? SCRUB_TRACK_LEFT_INSET_PX
  const rightInset = options.rightInset ?? SCRUB_TRACK_RIGHT_INSET_PX
  const bandHeight = options.bandHeight ?? SCRUB_BAND_HEIGHT_PX
  const y = clientY - hostRect.top
  const x = clientX - hostRect.left
  if (y < 0 || y > hostRect.height) return false
  if (y < hostRect.height - bandHeight) return false
  if (x < leftInset || x > hostRect.width - rightInset) return false
  return true
}

/**
 * @param {number} clientX
 * @param {{ left: number, width: number }} hostRect
 * @param {number} [leftInset]
 * @param {number} [rightInset]
 */
export function scrubRatioFromClientX(
  clientX,
  hostRect,
  leftInset = SCRUB_TRACK_LEFT_INSET_PX,
  rightInset = SCRUB_TRACK_RIGHT_INSET_PX
) {
  const trackLeft = hostRect.left + leftInset
  const trackWidth = hostRect.width - leftInset - rightInset
  if (trackWidth <= 0) return 0
  return Math.min(1, Math.max(0, (clientX - trackLeft) / trackWidth))
}

/**
 * @param {number} ratio 0..1
 * @param {number} duration
 */
export function scrubTimeFromRatio(ratio, duration) {
  const dur = Number(duration)
  if (!Number.isFinite(dur) || dur <= 0) return 0
  return Math.min(dur, Math.max(0, Number(ratio) * dur))
}

/**
 * 每次 hover 直接讀主播放器當下的 duration；串流載入期間 duration 可能在
 * loadedmetadata 後修正，不能只依賴先前同步到 Vue state 的值。
 *
 * @param {number} liveDuration
 * @param {number} fallbackDuration
 */
export function resolveScrubDuration(liveDuration, fallbackDuration) {
  const live = Number(liveDuration)
  if (Number.isFinite(live) && live > 0) return live
  const fallback = Number(fallbackDuration)
  return Number.isFinite(fallback) && fallback > 0 ? fallback : 0
}

/**
 * @param {number} currentPreviewTime
 * @param {number} targetTime
 * @param {number} [minDelta]
 */
export function shouldAttemptPreviewSeek(
  currentPreviewTime,
  targetTime,
  minDelta = SCRUB_MIN_SEEK_DELTA_SECONDS
) {
  if (!Number.isFinite(targetTime)) return false
  const current = Number(currentPreviewTime) || 0
  return Math.abs(targetTime - current) >= minDelta
}

/**
 * 預覽框水平位置（px，相對 host 左緣），置中於 scrub 點並 clamp 在軌道內。
 *
 * @param {number} ratio 0..1
 * @param {number} hostWidthPx
 * @param {number} [previewWidthPx]
 * @param {number} [leftInset]
 * @param {number} [rightInset]
 */
export function scrubPreviewLeftPx(
  ratio,
  hostWidthPx,
  previewWidthPx = SCRUB_PREVIEW_WIDTH_PX,
  leftInset = SCRUB_TRACK_LEFT_INSET_PX,
  rightInset = SCRUB_TRACK_RIGHT_INSET_PX
) {
  const trackWidth = Math.max(0, hostWidthPx - leftInset - rightInset)
  const centerInTrack = Math.min(1, Math.max(0, Number(ratio))) * trackWidth
  const rawLeft = leftInset + centerInTrack - previewWidthPx / 2
  const maxLeft = hostWidthPx - rightInset - previewWidthPx
  return Math.min(Math.max(leftInset, rawLeft), Math.max(leftInset, maxLeft))
}

export function formatVideoTime(seconds) {
  const total = Math.max(0, Math.floor(Number(seconds) || 0))
  const hours = Math.floor(total / 3600)
  const minutes = Math.floor((total % 3600) / 60)
  const remainder = total % 60
  if (hours > 0) {
    return `${hours}:${String(minutes).padStart(2, '0')}:${String(remainder).padStart(2, '0')}`
  }
  return `${minutes}:${String(remainder).padStart(2, '0')}`
}

export function getHoldSeekRate() {
  return 2
}

export function clampSeekTime(currentTime, deltaSeconds, duration) {
  let target = Math.max(0, Number(currentTime) + Number(deltaSeconds))
  if (Number.isFinite(duration) && duration > 0) target = Math.min(target, duration)
  return target
}

function isMediaHotkeyBlocked(event) {
  if (!event || event.altKey || event.ctrlKey || event.metaKey) return true
  const target = event.target
  const tagName = String(target?.tagName || '').toUpperCase()
  return Boolean(
    target?.isContentEditable ||
    tagName === 'INPUT' ||
    tagName === 'TEXTAREA' ||
    tagName === 'SELECT'
  )
}

/**
 * 將鍵盤左右方向鍵轉為與播放器畫面按鈕相同的跳轉秒數。
 * 在可編輯欄位或搭配系統快捷鍵修飾鍵時不處理。
 */
export function keyboardSeekDelta(event, stepSeconds = 10) {
  if (isMediaHotkeyBlocked(event)) return 0
  if (event.key === 'ArrowLeft') return -Math.abs(Number(stepSeconds) || 0)
  if (event.key === 'ArrowRight') return Math.abs(Number(stepSeconds) || 0)
  return 0
}

export function isKeyboardPlaybackToggle(event) {
  if (isMediaHotkeyBlocked(event) || event.repeat) return false
  return event.code === 'Space' || event.key === ' ' || event.key === 'Spacebar'
}

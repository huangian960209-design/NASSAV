import { ref } from 'vue'

/** 與 index.html 開頭的同步腳本使用同一個鍵。 */
export const TABLET_LAYOUT_STORAGE_KEY = 'nassav-tablet-layout'

/** 平板預設套用手機版；使用者可改存電腦版。 */
export const tabletDevice = ref(false)
export const tabletLayoutMode = ref('mobile')

/**
 * @param {{ userAgent?: string, platform?: string, maxTouchPoints?: number }} input
 */
export function isTabletUserAgent({
  userAgent = '',
  platform = '',
  maxTouchPoints = 0,
} = {}) {
  const iPad = /iPad/i.test(userAgent) || (platform === 'MacIntel' && maxTouchPoints > 1)
  if (iPad) return true
  return /Android/i.test(userAgent) && !/Mobile/i.test(userAgent)
}

export function isTabletDevice() {
  if (typeof navigator === 'undefined') return false
  return isTabletUserAgent({
    userAgent: navigator.userAgent || '',
    platform: navigator.platform || '',
    maxTouchPoints: navigator.maxTouchPoints || 0,
  })
}

export function readTabletLayoutMode() {
  try {
    return localStorage.getItem(TABLET_LAYOUT_STORAGE_KEY) === 'desktop' ? 'desktop' : 'mobile'
  } catch {
    return 'mobile'
  }
}

/** 真正的窄螢幕，或平板正套用手機版。 */
export function isPhoneLayout() {
  if (typeof document !== 'undefined' && document.documentElement.dataset.layout === 'mobile') {
    return true
  }
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false
  return window.matchMedia('(max-width: 767px)').matches
}

function applyTabletLayoutAttribute() {
  if (typeof document === 'undefined') return
  const root = document.documentElement
  if (tabletDevice.value && tabletLayoutMode.value === 'mobile') {
    root.dataset.layout = 'mobile'
    return
  }
  delete root.dataset.layout
}

export function initTabletLayout() {
  tabletDevice.value = isTabletDevice()
  tabletLayoutMode.value = tabletDevice.value ? readTabletLayoutMode() : 'mobile'
  applyTabletLayoutAttribute()
}

export function setTabletLayoutMode(mode) {
  const next = mode === 'desktop' ? 'desktop' : 'mobile'
  tabletLayoutMode.value = next
  try {
    localStorage.setItem(TABLET_LAYOUT_STORAGE_KEY, next)
  } catch {
    // 私密瀏覽可能擋住儲存，這次切換仍然生效。
  }
  applyTabletLayoutAttribute()
}

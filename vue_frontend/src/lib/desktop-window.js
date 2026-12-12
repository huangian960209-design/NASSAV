/** @typedef {{ available: boolean, borderless: boolean, fullscreen: boolean }} DesktopWindowState */

/** @returns {import('../types/desktop-window').NassavDesktopApi | null} */
export function getNassavDesktopApi() {
  if (typeof window === 'undefined') return null
  return window.nassavDesktop ?? null
}

export function isNassavDesktop() {
  const api = getNassavDesktopApi()
  return Boolean(api?.getWindowState)
}

export function canRestartDesktopApp() {
  const api = getNassavDesktopApi()
  return typeof api?.restartApp === 'function'
}

export function restartDesktopApp() {
  const api = getNassavDesktopApi()
  if (typeof api?.restartApp !== 'function') {
    return Promise.reject(new Error('desktop restart is unavailable'))
  }
  return api.restartApp()
}

/** @returns {Promise<DesktopWindowState>} */
export async function fetchDesktopWindowState() {
  const api = getNassavDesktopApi()
  if (!api?.getWindowState) {
    return { available: false, borderless: false, fullscreen: false }
  }
  return api.getWindowState()
}

/** @param {boolean} enabled @returns {Promise<DesktopWindowState>} */
export async function setDesktopWindowFullscreen(enabled) {
  const api = getNassavDesktopApi()
  if (!api?.setWindowFullscreen) {
    return { available: false, borderless: false, fullscreen: false }
  }
  return api.setWindowFullscreen(enabled)
}

/** @param {boolean} enabled @returns {Promise<DesktopWindowState>} */
export async function setDesktopWindowBorderless(enabled) {
  const api = getNassavDesktopApi()
  if (!api?.setWindowBorderless) {
    return { available: false, borderless: false, fullscreen: false }
  }
  return api.setWindowBorderless(enabled)
}

/** @returns {Promise<import('../types/desktop-window').LanAccessState | null>} */
export function fetchLanAccessState() {
  const api = getNassavDesktopApi()
  if (typeof api?.getLanAccess !== 'function') return Promise.resolve(null)
  return api.getLanAccess()
}

/** @param {boolean} enabled */
export function setLanAccess(enabled) {
  const api = getNassavDesktopApi()
  if (typeof api?.setLanAccess !== 'function') {
    return Promise.reject(new Error('lan access is unavailable'))
  }
  return api.setLanAccess(enabled)
}

/** @param {(state: DesktopWindowState) => void} callback @returns {(() => void) | null} */
export function subscribeDesktopWindowState(callback) {
  const api = getNassavDesktopApi()
  if (!api?.onWindowStateChanged) return null
  return api.onWindowStateChanged(callback)
}

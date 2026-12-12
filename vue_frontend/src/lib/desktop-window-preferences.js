const STORAGE_KEY = 'nassav.desktopWindowPreferences'

/** @returns {{ borderless: boolean, fullscreen: boolean }} */
export function loadDesktopWindowPreferences() {
  const fallback = { borderless: false, fullscreen: false }
  if (typeof localStorage === 'undefined') return fallback
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return fallback
    const parsed = JSON.parse(raw)
    return {
      borderless: Boolean(parsed.borderless),
      fullscreen: Boolean(parsed.fullscreen),
    }
  } catch {
    return fallback
  }
}

/** @param {{ borderless: boolean, fullscreen: boolean }} prefs */
export function saveDesktopWindowPreferences(prefs) {
  if (typeof localStorage === 'undefined') return
  localStorage.setItem(
    STORAGE_KEY,
    JSON.stringify({
      borderless: Boolean(prefs.borderless),
      fullscreen: Boolean(prefs.fullscreen),
    })
  )
}

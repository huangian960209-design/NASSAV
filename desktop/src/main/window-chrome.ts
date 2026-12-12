import type { BrowserWindow, BrowserWindowConstructorOptions, WebPreferences } from 'electron'

export type WindowChromeState = {
  available: boolean
  borderless: boolean
  fullscreen: boolean
}

export const DEFAULT_WINDOW_CHROME_STATE: WindowChromeState = {
  available: false,
  borderless: false,
  fullscreen: false,
}

const TITLE_BAR_OVERLAY = {
  color: '#111827',
  symbolColor: '#f9fafb',
  height: 38,
} as const

export function buildMainWindowOptions(
  webPreferences: WebPreferences
): BrowserWindowConstructorOptions {
  const options: BrowserWindowConstructorOptions = {
    width: 1440,
    height: 900,
    minWidth: 960,
    minHeight: 640,
    show: false,
    backgroundColor: '#111827',
    autoHideMenuBar: true,
    webPreferences,
  }
  if (process.platform === 'win32' || process.platform === 'linux') {
    options.titleBarOverlay = { ...TITLE_BAR_OVERLAY }
  }
  if (process.platform === 'darwin') {
    options.titleBarStyle = 'hiddenInset'
  }
  return options
}

export function readWindowChromeState(
  window: BrowserWindow | null,
  borderless: boolean
): WindowChromeState {
  if (!window || window.isDestroyed()) {
    return { ...DEFAULT_WINDOW_CHROME_STATE }
  }
  return {
    available: true,
    borderless,
    fullscreen: window.isFullScreen(),
  }
}

export function applyWindowFullscreen(window: BrowserWindow, enabled: boolean): void {
  if (window.isDestroyed() || window.isFullScreen() === enabled) {
    return
  }
  window.setFullScreen(enabled)
}

export function applyWindowBorderless(window: BrowserWindow, enabled: boolean): void {
  if (window.isDestroyed()) {
    return
  }
  window.setMenuBarVisibility(!enabled)
  if (enabled) {
    window.removeMenu()
    if (!window.isMaximized() && !window.isFullScreen()) {
      window.maximize()
    }
  }
  if (process.platform === 'win32' || process.platform === 'linux') {
    window.setTitleBarOverlay(
      enabled ? { ...TITLE_BAR_OVERLAY, height: 0 } : { ...TITLE_BAR_OVERLAY }
    )
  }
  if (process.platform === 'darwin') {
    window.setWindowButtonVisibility(!enabled)
  }
}

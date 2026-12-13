import type {
  BrowserWindow,
  BrowserWindowConstructorOptions,
  TitleBarOverlay,
  WebPreferences,
} from 'electron'
import type { WindowTitleBarTheme } from './types.js'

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

export const TITLE_BAR_HEIGHT = 38

export function buildTitleBarOverlay(
  theme: WindowTitleBarTheme,
  borderless: boolean
): TitleBarOverlay {
  return {
    color: '#00000000',
    symbolColor: theme === 'light' ? '#171717' : '#fafafa',
    height: borderless ? 0 : TITLE_BAR_HEIGHT,
  }
}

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
    options.titleBarStyle = 'hidden'
    options.titleBarOverlay = buildTitleBarOverlay('dark', false)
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

export function applyWindowTitleBarTheme(
  window: BrowserWindow,
  theme: WindowTitleBarTheme,
  borderless: boolean
): void {
  if (window.isDestroyed()) {
    return
  }
  if (process.platform === 'win32' || process.platform === 'linux') {
    window.setTitleBarOverlay(buildTitleBarOverlay(theme, borderless))
  }
}

export function applyWindowBorderless(
  window: BrowserWindow,
  enabled: boolean,
  theme: WindowTitleBarTheme = 'dark'
): void {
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
    window.setTitleBarOverlay(buildTitleBarOverlay(theme, enabled))
  }
  if (process.platform === 'darwin') {
    window.setWindowButtonVisibility(!enabled)
  }
}

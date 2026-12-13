import assert from 'node:assert/strict'
import test from 'node:test'
import type { BrowserWindow, TitleBarOverlay } from 'electron'
import {
  applyWindowBorderless,
  applyWindowTitleBarTheme,
  buildMainWindowOptions,
  buildTitleBarOverlay,
  TITLE_BAR_HEIGHT,
} from '../src/main/window-chrome.js'

test('buildMainWindowOptions hides menu bar and enables hidden titlebar overlay on desktop', () => {
  const options = buildMainWindowOptions({ sandbox: true })
  assert.equal(options.autoHideMenuBar, true)
  assert.equal(options.backgroundColor, '#111827')
  if (process.platform === 'win32' || process.platform === 'linux') {
    assert.equal(options.titleBarStyle, 'hidden')
    assert.deepEqual(options.titleBarOverlay, {
      color: '#00000000',
      symbolColor: '#fafafa',
      height: TITLE_BAR_HEIGHT,
    })
  }
})

test('buildTitleBarOverlay adapts symbolColor to light/dark theme and collapses height in borderless', () => {
  assert.deepEqual(buildTitleBarOverlay('dark', false), {
    color: '#00000000',
    symbolColor: '#fafafa',
    height: TITLE_BAR_HEIGHT,
  })
  assert.deepEqual(buildTitleBarOverlay('light', false), {
    color: '#00000000',
    symbolColor: '#171717',
    height: TITLE_BAR_HEIGHT,
  })
  assert.deepEqual(buildTitleBarOverlay('light', true), {
    color: '#00000000',
    symbolColor: '#171717',
    height: 0,
  })
})

test('applyWindowTitleBarTheme and applyWindowBorderless update overlay and ignore destroyed windows', () => {
  const overlayCalls: TitleBarOverlay[] = []
  let destroyed = false
  const fakeWindow = {
    isDestroyed: () => destroyed,
    setMenuBarVisibility: () => {},
    removeMenu: () => {},
    isMaximized: () => true,
    isFullScreen: () => false,
    maximize: () => {},
    setWindowButtonVisibility: () => {},
    setTitleBarOverlay: (overlay: TitleBarOverlay) => {
      overlayCalls.push(overlay)
    },
  } as unknown as BrowserWindow

  applyWindowTitleBarTheme(fakeWindow, 'light', false)
  applyWindowBorderless(fakeWindow, true, 'light')
  applyWindowBorderless(fakeWindow, false, 'light')

  if (process.platform === 'win32' || process.platform === 'linux') {
    assert.deepEqual(overlayCalls, [
      { color: '#00000000', symbolColor: '#171717', height: TITLE_BAR_HEIGHT },
      { color: '#00000000', symbolColor: '#171717', height: 0 },
      { color: '#00000000', symbolColor: '#171717', height: TITLE_BAR_HEIGHT },
    ])
  }

  destroyed = true
  applyWindowTitleBarTheme(fakeWindow, 'dark', false)
  if (process.platform === 'win32' || process.platform === 'linux') {
    assert.equal(overlayCalls.length, 3)
  }
})

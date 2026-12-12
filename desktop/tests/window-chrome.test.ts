import assert from 'node:assert/strict'
import test from 'node:test'
import { buildMainWindowOptions } from '../src/main/window-chrome.js'

test('buildMainWindowOptions hides menu bar by default', () => {
  const options = buildMainWindowOptions({ sandbox: true })
  assert.equal(options.autoHideMenuBar, true)
  assert.equal(options.backgroundColor, '#111827')
})

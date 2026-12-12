import assert from 'node:assert/strict'
import { test } from 'node:test'

import {
  clampSeekTime,
  formatVideoTime,
  getHoldSeekRate,
  isKeyboardPlaybackToggle,
  keyboardSeekDelta,
} from '../src/lib/video-seek.js'

test('formatVideoTime formats minute and hour targets', () => {
  assert.equal(formatVideoTime(79.9), '1:19')
  assert.equal(formatVideoTime(3671), '1:01:11')
  assert.equal(formatVideoTime(-10), '0:00')
})

test('getHoldSeekRate stays at 2x', () => {
  assert.equal(getHoldSeekRate(500), 2)
  assert.equal(getHoldSeekRate(1499), 2)
  assert.equal(getHoldSeekRate(1500), 2)
  assert.equal(getHoldSeekRate(3000), 2)
})

test('clampSeekTime keeps seeks inside video bounds', () => {
  assert.equal(clampSeekTime(5, -10, 120), 0)
  assert.equal(clampSeekTime(115, 10, 120), 120)
  assert.equal(clampSeekTime(50, 10, Number.NaN), 60)
})

test('keyboardSeekDelta maps arrows and ignores editable targets', () => {
  assert.equal(keyboardSeekDelta({ key: 'ArrowLeft' }), -10)
  assert.equal(keyboardSeekDelta({ key: 'ArrowRight' }), 10)
  assert.equal(keyboardSeekDelta({ key: 'ArrowRight', ctrlKey: true }), 0)
  assert.equal(
    keyboardSeekDelta({ key: 'ArrowLeft', target: { tagName: 'INPUT' } }),
    0
  )
  assert.equal(keyboardSeekDelta({ key: 'Space' }), 0)
})

test('isKeyboardPlaybackToggle accepts a single unmodified space press', () => {
  assert.equal(isKeyboardPlaybackToggle({ code: 'Space', key: ' ' }), true)
  assert.equal(isKeyboardPlaybackToggle({ code: 'Space', key: ' ', repeat: true }), false)
  assert.equal(isKeyboardPlaybackToggle({ code: 'Space', key: ' ', altKey: true }), false)
  assert.equal(
    isKeyboardPlaybackToggle({ code: 'Space', key: ' ', target: { tagName: 'TEXTAREA' } }),
    false
  )
})

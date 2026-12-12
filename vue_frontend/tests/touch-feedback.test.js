import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import test from 'node:test'
import {
  PRESS_MIN_VISIBLE_MS,
  hapticAllowed,
  movementCancelsPress,
  releaseDelay,
} from '../src/lib/touch-feedback.js'

const root = dirname(fileURLToPath(import.meta.url))

test('小幅晃動仍算按下，滑開才取消', () => {
  assert.equal(movementCancelsPress(2, 3), false)
  assert.equal(movementCancelsPress(10, 0), false)
  assert.equal(movementCancelsPress(11, 0), true)
  assert.equal(movementCancelsPress(0, 12), true)
})

test('只有矮的觸控目標才震動', () => {
  assert.equal(hapticAllowed(44, 'touch'), true)
  assert.equal(hapticAllowed(72, 'pen'), true)
  assert.equal(hapticAllowed(180, 'touch'), false)
  assert.equal(hapticAllowed(44, 'mouse'), false)
  assert.equal(hapticAllowed(0, 'touch'), false)
})

test('點太快時仍保留最短可見時間', () => {
  assert.equal(releaseDelay(0, 100), PRESS_MIN_VISIBLE_MS)
  assert.equal(releaseDelay(1000, 1020), 70)
  assert.equal(releaseDelay(1000, 1200), 0)
})

test('手機版樣式與啟動點都接上觸碰回饋', () => {
  const css = readFileSync(join(root, '../src/styles/main.css'), 'utf8')
  const main = readFileSync(join(root, '../src/main.js'), 'utf8')
  assert.match(css, /@media \(max-width: 767px\)[\s\S]*\.touch-press\.touch-press/)
  assert.match(css, /-webkit-tap-highlight-color:\s*transparent/)
  assert.match(main, /installTouchFeedback\(\)/)
})

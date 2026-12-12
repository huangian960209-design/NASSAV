import assert from 'node:assert/strict'
import { test } from 'node:test'
import { subtitlePresets } from '../src/lib/subtitle-presets.js'
import { subtitleProgress } from '../src/lib/subtitle-progress.js'

test('presets select real independent model and processing options', () => {
  assert.equal(subtitlePresets.fast.translation, 'local')
  assert.equal(subtitlePresets.balanced.translation, 'hy-mt3')
  assert.equal(subtitlePresets.high.translation, 'hy-mt3-7b')
  assert.equal(subtitlePresets.extreme.quality, 'extreme')
  assert.ok(subtitlePresets.extreme.refine && subtitlePresets.extreme.rerecognize)
  assert.ok(!subtitlePresets.high.refine)
})

test('progress distinguishes real local repair and translation review', () => {
  assert.equal(
    subtitleProgress({ state: 'running', stage: 'rerecognize', mode: 'ja', progress: 50 }).label,
    '局部重新辨識'
  )
  assert.equal(
    subtitleProgress({
      state: 'running',
      stage: 'translate_zh',
      mode: 'zh',
      refine: true,
      progress: 50,
    }).label,
    '字幕翻譯與二次校正'
  )
})

import assert from 'node:assert/strict'
import test from 'node:test'

import { estimateCupFromMeasurements } from '../src/lib/actor-cup.js'

test('胸圍減去腰圍加 3.8 後對到最近的罩杯', () => {
  assert.equal(estimateCupFromMeasurements(89, 60), 'G')
  assert.equal(estimateCupFromMeasurements(88, 59), 'G')
  assert.equal(estimateCupFromMeasurements(83.7, 69.2), 'A')
})

test('缺胸圍或腰圍時不估算', () => {
  assert.equal(estimateCupFromMeasurements(89, ''), '')
  assert.equal(estimateCupFromMeasurements(null, 60), '')
})

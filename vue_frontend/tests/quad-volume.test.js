import assert from 'node:assert/strict'
import { test } from 'node:test'

import {
  channelPercentFromGain,
  clampVolumePercent,
  quadChannelGain,
} from '../src/lib/quad-volume.js'

test('clampVolumePercent keeps 0–100 integers', () => {
  assert.equal(clampVolumePercent(50.4), 50)
  assert.equal(clampVolumePercent(-4), 0)
  assert.equal(clampVolumePercent(140), 100)
  assert.equal(clampVolumePercent('nope'), 0)
})

test('quadChannelGain multiplies master and channel', () => {
  assert.equal(quadChannelGain(100, 100), 1)
  assert.equal(quadChannelGain(50, 50), 0.25)
  assert.equal(quadChannelGain(0, 80), 0)
  assert.equal(quadChannelGain(80, 0), 0)
})

test('channelPercentFromGain inverts the master scale', () => {
  assert.equal(channelPercentFromGain(100, 0.4), 40)
  assert.equal(channelPercentFromGain(50, 0.25), 50)
  assert.equal(channelPercentFromGain(0, 0.8), 0)
})

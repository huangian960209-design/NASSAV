import assert from 'node:assert/strict'
import { test } from 'node:test'

import { shouldOfferResume } from '../src/lib/playback-progress.js'

test('shouldOfferResume requires meaningful position and remaining duration', () => {
  assert.equal(shouldOfferResume(5, 3600), false)
  assert.equal(shouldOfferResume(600, 620), false)
  assert.equal(shouldOfferResume(600, 3600), true)
})

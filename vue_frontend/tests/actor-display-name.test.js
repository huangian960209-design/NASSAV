import assert from 'node:assert/strict'
import { test } from 'node:test'

import { displayActorName } from '../src/lib/actor-display-name.js'

const actor = { name: '庵ひめか', profile: { name_zh: '庵姬花' } }

test('japanese display uses the library name', () => {
  assert.equal(displayActorName(actor, 'ja'), '庵ひめか')
})

test('chinese display uses name_zh and falls back when it is empty', () => {
  assert.equal(displayActorName(actor, 'zh'), '庵姬花')
  assert.equal(displayActorName({ name: '五日市芽依', profile: { name_zh: '' } }, 'zh'), '五日市芽依')
})

import assert from 'node:assert/strict'
import { test } from 'node:test'

import {
  filterNonEmptyRelatedSections,
  pickRelatedWorkTitle,
  relatedWorkToQueuePayload,
} from '../src/lib/related-recommendations.js'

test('pickRelatedWorkTitle respects display preference and falls back', () => {
  const item = {
    avid: 'TST-001',
    translated_title: '中文標題',
    source_title: 'Source',
    original_title: 'Original',
  }
  assert.equal(pickRelatedWorkTitle(item, 'translated_title'), '中文標題')
  assert.equal(pickRelatedWorkTitle(item, 'source_title'), 'Source')
  assert.equal(pickRelatedWorkTitle({ avid: 'X' }, 'translated_title'), 'X')
})

test('relatedWorkToQueuePayload maps has_video for theater mode', () => {
  const payload = relatedWorkToQueuePayload({
    avid: 'TST-002',
    translated_title: '作品',
    has_video: true,
  })
  assert.equal(payload.avid, 'TST-002')
  assert.equal(payload.title, '作品')
  assert.equal(payload.has_video, true)
})

test('filterNonEmptyRelatedSections drops empty groups', () => {
  const filtered = filterNonEmptyRelatedSections([
    { id: 'series', items: [] },
    { id: 'actor', items: [{ avid: 'A' }] },
  ])
  assert.equal(filtered.length, 1)
  assert.equal(filtered[0].id, 'actor')
})

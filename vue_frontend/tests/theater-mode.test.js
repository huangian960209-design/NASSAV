import assert from 'node:assert/strict'
import { test } from 'node:test'

import {
  buildInitialQuadSlotIndices,
  findNextPlayableIndex,
  normalizeQueueItem,
  reconcileQuadSlotIndices,
  reorderQueueItems,
  resolveIndexAfterReorder,
  snapshotLiveQueueItemForPersistence,
} from '../src/lib/theater-mode.js'

test('snapshotLiveQueueItemForPersistence drops saved preset segments', () => {
  const snap = snapshotLiveQueueItemForPersistence({
    avid: 'ABC-123',
    title: 'T',
    hasVideo: true,
    presetSegments: [{ startSeconds: 0, endSeconds: 60 }],
    segments: [{ startSeconds: 10, endSeconds: 20 }],
  })
  assert.equal(snap.avid, 'ABC-123')
  assert.equal(snap.presetSegments, undefined)
  assert.equal(snap.segments, undefined)
})

test('normalizeQueueItem maps resource fields', () => {
  const item = normalizeQueueItem({
    avid: 'ssis-001',
    translated_title: '標題',
    has_video: true,
  })
  assert.equal(item.avid, 'SSIS-001')
  assert.equal(item.title, '標題')
  assert.equal(item.hasVideo, true)
})

test('findNextPlayableIndex skips undownloaded entries', () => {
  const items = [{ hasVideo: false }, { hasVideo: true }, { hasVideo: true }]
  assert.equal(findNextPlayableIndex(items, 0), 1)
  assert.equal(findNextPlayableIndex(items, 2), 2)
  assert.equal(findNextPlayableIndex(items, 3), -1)
})

test('reorderQueueItems moves entries', () => {
  const items = [{ id: 'a' }, { id: 'b' }, { id: 'c' }]
  const next = reorderQueueItems(items, 2, 0)
  assert.deepEqual(next.map((item) => item.id), ['c', 'a', 'b'])
})

test('resolveIndexAfterReorder tracks current playback index', () => {
  assert.equal(resolveIndexAfterReorder(2, 2, 0, 3), 0)
  assert.equal(resolveIndexAfterReorder(1, 0, 2, 3), 0)
})

test('buildInitialQuadSlotIndices picks unique playable entries', () => {
  const items = [
    { hasVideo: true },
    { hasVideo: false },
    { hasVideo: true },
    { hasVideo: true },
    { hasVideo: true },
  ]
  assert.deepEqual(buildInitialQuadSlotIndices(items, 0), [0, 2, 3, 4])
  assert.deepEqual(buildInitialQuadSlotIndices(items, 3), [3, 4, 0, 2])
})

test('reconcileQuadSlotIndices drops invalid and duplicate slots', () => {
  assert.deepEqual(reconcileQuadSlotIndices([0, 0, 5, -1], 3), [0, -1, -1, -1])
})

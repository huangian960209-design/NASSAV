import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import {
  buildSavedPlaybackQueue,
  liveQueueItemFromSavedPresetItem,
  presetSegmentFromLabels,
  presetSegmentsToRangeMarkers,
  removeSavedPlaybackQueue,
  savedPresetHasCustomSegments,
  savedQueuePresetSummary,
  segmentFromDurationSeconds,
  mergeImportedSavedPlaybackQueues,
  upsertSavedPlaybackQueue,
} from '../src/lib/saved-playback-queues.js'

describe('saved-playback-queues', () => {
  it('builds and upserts presets', () => {
    const preset = buildSavedPlaybackQueue({
      name: '週末',
      items: [{ avid: 'ABC-123', title: 'T', hasVideo: true }],
      settings: { autoPlayNext: false, skipOnFailure: true, playSegmentsOnly: true },
    })
    assert.ok(preset?.id)
    assert.equal(preset.items.length, 1)
    assert.equal(preset.settings.playSegmentsOnly, true)

    const list = upsertSavedPlaybackQueue([], preset)
    assert.equal(list.length, 1)
    const updated = upsertSavedPlaybackQueue(list, {
      ...preset,
      name: '週末改',
      items: preset.items,
    })
    assert.equal(updated.length, 1)
    assert.equal(updated[0].name, '週末改')
    assert.equal(removeSavedPlaybackQueue(updated, preset.id).length, 0)
  })

  it('merges imported presets by id', () => {
    const existing = buildSavedPlaybackQueue({
      name: '舊名',
      id: 'sq-test-1',
      items: [{ avid: 'ABC-123', title: 'T', hasVideo: true }],
      settings: { autoPlayNext: true, skipOnFailure: true, playSegmentsOnly: false },
    })
    const merged = mergeImportedSavedPlaybackQueues(existing ? [existing] : [], [
      {
        id: 'sq-test-1',
        name: '新名',
        items: [{ avid: 'ABC-123', title: 'T2', hasVideo: true }],
        settings: { autoPlayNext: false, skipOnFailure: true, playSegmentsOnly: true },
      },
      buildSavedPlaybackQueue({
        name: '另一組',
        items: [{ avid: 'DEF-456', title: 'U', hasVideo: false }],
        settings: { autoPlayNext: true, skipOnFailure: true, playSegmentsOnly: false },
      }),
    ])
    assert.equal(merged.length, 2)
    assert.equal(merged.find((item) => item.id === 'sq-test-1')?.name, '新名')
  })

  it('stores custom segments and maps to playback markers', () => {
    const seg = presetSegmentFromLabels('1:00', '2:30')
    assert.ok(seg)
    const preset = buildSavedPlaybackQueue({
      name: '精華',
      items: [
        {
          avid: 'SSIS-001',
          title: 'X',
          hasVideo: true,
          segments: [seg],
        },
      ],
      settings: { autoPlayNext: true, skipOnFailure: true, playSegmentsOnly: false },
    })
    assert.equal(savedPresetHasCustomSegments(preset), true)
    assert.equal(savedQueuePresetSummary(preset), '自訂區段')
    assert.equal(
      savedQueuePresetSummary({
        ...preset,
        settings: { ...preset.settings, playSegmentsOnly: true, autoPlayNext: false },
      }),
      '自訂區段 · 只播區段 · 不連播'
    )
    const live = liveQueueItemFromSavedPresetItem(preset.items[0])
    assert.ok(live?.presetSegments?.length)
    const markers = presetSegmentsToRangeMarkers(live.presetSegments)
    assert.equal(markers.length, 1)
    assert.equal(markers[0].kind, 'range')
  })

  it('builds a segment from a free duration in seconds', () => {
    const seg = segmentFromDurationSeconds(38 * 60 + 17, 90, 2 * 3600)
    assert.equal(seg?.startSeconds, 2297)
    assert.equal(seg?.endSeconds, 2387)
    assert.equal(segmentFromDurationSeconds(100, 0), null)
    assert.equal(segmentFromDurationSeconds(7100, 80, 7112)?.endSeconds, 7112)
    assert.equal(segmentFromDurationSeconds(7112, 30, 7112), null)
  })
})

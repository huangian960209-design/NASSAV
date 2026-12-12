import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import {
  absorbReelClips,
  chunkResources,
  clipsFromOrderedQueue,
  clipsFromResource,
  collectableClipRange,
  highlightClipBounds,
  interleaveClips,
  randomReelClipRatios,
  reelClipKey,
  spacedReelClipRatios,
  spreadReelClips,
} from '../src/lib/reel-feed.js'

describe('reel-feed', () => {
  it('keeps only the fields the reel caption needs', () => {
    const clips = clipsFromResource(
      {
        avid: 'ABC-123',
        original_title: 'original',
        source_title: 'source',
        translated_title: 'translated',
        duration: 1000,
        actor_cards: [
          { id: 7, name: '三上悠亜', name_zh: '三上悠亞', has_avatar: true },
          { id: 0, name: '略過' },
        ],
        thumbnail_url: '/cover',
      },
      20
    )
    assert.equal(clips.length, 7)
    const whole = clipsFromResource({ avid: 'ABC-123', duration: 1000 }, 0)
    assert.equal(whole.length, 1)
    assert.equal(whole[0].clipWhole, true)
    assert.equal(whole[0].highlightWindow, false)
    assert.deepEqual(Object.keys(clips[0]).sort(), [
      'actorCards',
      'avid',
      'clipCount',
      'clipEnd',
      'clipIndex',
      'clipRatio',
      'clipStart',
      'duration',
      'highlightWindow',
      'original_title',
      'source_title',
      'translated_title',
    ])
    assert.deepEqual(clips[0].actorCards, [
      { id: 7, name: '三上悠亜', name_zh: '三上悠亞', hasAvatar: true },
    ])
    assert.equal(clips[0].avid, 'ABC-123')
    assert.equal(clips[0].clipCount, 7)
    assert.ok(clips.every((clip) => clip.clipStart >= 200 && clip.clipEnd <= 920))
    assert.ok(clips.every((clip) => Math.abs(clip.clipEnd - clip.clipStart - 20) < 1e-9))
  })

  it('draws each highlight start between 20% and 92% of the duration', () => {
    let step = 0
    const ratios = randomReelClipRatios(7, () => {
      step += 1
      return step / 7
    })
    assert.deepEqual(
      ratios.map((ratio) => Number(ratio.toFixed(4))),
      [0.3029, 0.4057, 0.5086, 0.6114, 0.7143, 0.8171, 0.92]
    )
  })

  it('chunks a downloaded page into idle-sized groups', () => {
    const resources = Array.from({ length: 45 }, (_, index) => index)
    const chunks = chunkResources(resources, 20)
    assert.deepEqual(
      chunks.map((chunk) => chunk.length),
      [20, 20, 5]
    )
  })

  it('interleaves a new page into the upcoming tail', () => {
    assert.deepEqual(interleaveClips(['a', 'b'], ['c', 'd']), ['c', 'a', 'd', 'b'])
  })

  it('does not move the clip that is already playing', () => {
    const existing = [
      { avid: 'NOW', clipStart: 10 },
      { avid: 'A', clipStart: 1 },
      { avid: 'B', clipStart: 2 },
    ]
    const merged = absorbReelClips(
      existing,
      [
        { avid: 'NOW', clipStart: 10 },
        { avid: 'C', clipStart: 3 },
        { avid: 'D', clipStart: 4 },
      ],
      1
    )
    assert.equal(reelClipKey(merged[1]), 'A-1')
    assert.deepEqual(
      merged.slice(0, 2).map((clip) => clip.avid),
      ['NOW', 'A']
    )
    assert.deepEqual(
      merged
        .slice(2)
        .map((clip) => clip.avid)
        .sort(),
      ['B', 'C', 'D']
    )
  })

  it('spaces highlights from the same video so the segments do not overlap', () => {
    const ratios = spacedReelClipRatios(7, 1000, 300, () => 0.5)
    const starts = ratios.map((ratio) => ratio * 1000).sort((a, b) => a - b)
    assert.equal(starts.length, 2)
    assert.ok(starts[0] >= 200)
    assert.ok(starts[1] + 300 <= 920)
    assert.ok(starts[1] - starts[0] >= 300)
  })

  it('keeps a long highlight inside 20% to 92% instead of running to the ending', () => {
    const clips = clipsFromResource({ avid: 'LONG', duration: 1000 }, 900)
    assert.equal(clips.length, 1)
    assert.equal(clips[0].clipStart, 200)
    assert.equal(clips[0].clipEnd, 920)
  })

  it('keeps a ratio when the catalog duration is missing and applies it to the real file', () => {
    const clips = clipsFromResource({ avid: 'UNKNOWN', duration: 0 }, 20)
    assert.equal(clips.length, 7)
    assert.ok(clips.every((clip) => clip.clipRatio >= 0.2 && clip.clipRatio <= 0.92))
    assert.equal(new Set(clips.map((clip) => reelClipKey(clip))).size, 7)
    const bounds = highlightClipBounds(clips[0], 2000, 20)
    assert.ok(bounds.start >= 400)
    assert.ok(bounds.end <= 1840)
  })

  it('clamps playback of a highlight back into 20% to 92% of the real duration', () => {
    const bounds = highlightClipBounds(
      { duration: 1000, clipStart: 0, clipEnd: 50, highlightWindow: true },
      1000,
      50
    )
    assert.equal(bounds.start, 200)
    assert.equal(bounds.end, 250)
  })

  it('shows a different video before repeating another segment', () => {
    const clips = ['A', 'B'].flatMap((avid) =>
      Array.from({ length: 7 }, (_, index) => ({ avid, clipStart: index }))
    )
    const spread = spreadReelClips(clips, () => 0)
    assert.equal(spread.length, 14)
    assert.ok(spread.every((clip, index) => index === 0 || clip.avid !== spread[index - 1].avid))
    assert.equal(spread.filter((clip) => clip.avid === 'A').length, 7)
  })

  it('plays a collection in list order and keeps each saved clip range', () => {
    const clips = clipsFromOrderedQueue([
      {
        id: 'whole',
        avid: 'AAA-001',
        title: '整部',
        hasVideo: true,
      },
      {
        id: 'missing',
        avid: 'BBB-002',
        title: '沒有影片',
        hasVideo: false,
      },
      {
        id: 'clip',
        avid: 'CCC-003',
        title: '精華',
        hasVideo: true,
        presetSegments: [
          { startSeconds: 12.5, endSeconds: 32.5 },
          { startSeconds: 90, endSeconds: 110 },
        ],
      },
    ])
    assert.deepEqual(
      clips.map((clip) => [clip.avid, clip.clipStart, clip.clipEnd, clip.clipWhole]),
      [
        ['AAA-001', 0, 0, true],
        ['CCC-003', 12.5, 32.5, false],
        ['CCC-003', 90, 110, false],
      ]
    )
    assert.equal(clips[1].clipIndex, 0)
    assert.equal(clips[2].clipCount, 2)
    assert.notEqual(reelClipKey(clips[1]), reelClipKey(clips[2]))
  })

  it('waits for a real duration before a whole video can be collected', () => {
    const whole = { avid: 'AAA-001', clipStart: 0, clipEnd: 0, clipWhole: true }
    assert.equal(collectableClipRange(whole, { start: 0, end: 20 }, 0), null)
    assert.deepEqual(collectableClipRange(whole, { start: 0, end: 1000 }, 1000), {
      clipStart: 0,
      clipEnd: 1000,
    })
    assert.deepEqual(
      collectableClipRange({ avid: 'CCC-003', clipStart: 12.5, clipEnd: 32.5 }, null, 0),
      { clipStart: 12.5, clipEnd: 32.5 }
    )
  })
})

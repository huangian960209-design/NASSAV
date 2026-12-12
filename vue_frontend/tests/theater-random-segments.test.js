import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import {
  buildTheaterRandomSegmentPool,
  canUseTheaterRandomSegments,
  pickRandomTheaterSegment,
  THEATER_RANDOM_SEGMENT_MIN_COUNT,
  theaterRandomSegmentEntriesMatch,
} from '../src/lib/theater-random-segments.js'

describe('theater-random-segments', () => {
  it('builds pool from preset and note ranges', () => {
    const items = [
      {
        avid: 'AAA-001',
        hasVideo: true,
        presetSegments: [{ startSeconds: 0, endSeconds: 10 }],
      },
      {
        avid: 'BBB-002',
        hasVideo: true,
      },
    ]
    const noteMarkersByAvid = {
      'BBB-002': [{ kind: 'range', startSeconds: 5, endSeconds: 15 }],
    }
    const pool = buildTheaterRandomSegmentPool(items, noteMarkersByAvid, true)
    assert.equal(pool.length, 2)
    assert.equal(pool[0].queueIndex, 0)
    assert.equal(pool[1].queueIndex, 1)
  })

  it('requires at least three segments for random mode', () => {
    assert.equal(THEATER_RANDOM_SEGMENT_MIN_COUNT, 3)
    assert.equal(canUseTheaterRandomSegments([{}, {}]), false)
    assert.equal(canUseTheaterRandomSegments([{}, {}, {}]), true)
  })

  it('pickRandomTheaterSegment avoids consecutive segments from the same video', () => {
    const pool = [
      { queueIndex: 0, segmentIndex: 0, marker: { kind: 'range', startSeconds: 0, endSeconds: 1 } },
      { queueIndex: 0, segmentIndex: 1, marker: { kind: 'range', startSeconds: 2, endSeconds: 3 } },
      { queueIndex: 1, segmentIndex: 0, marker: { kind: 'range', startSeconds: 4, endSeconds: 5 } },
    ]
    const last = pool[0]
    for (let i = 0; i < 30; i += 1) {
      const picked = pickRandomTheaterSegment(pool, last)
      assert.notEqual(picked.queueIndex, last.queueIndex)
    }
  })

  it('theaterRandomSegmentEntriesMatch compares queue and segment index', () => {
    const a = { queueIndex: 1, segmentIndex: 2, marker: {} }
    const b = { queueIndex: 1, segmentIndex: 2, marker: {} }
    const c = { queueIndex: 1, segmentIndex: 0, marker: {} }
    assert.equal(theaterRandomSegmentEntriesMatch(a, b), true)
    assert.equal(theaterRandomSegmentEntriesMatch(a, c), false)
  })

  it('pickRandomTheaterSegment allows same video when no other videos in pool', () => {
    const pool = [
      { queueIndex: 0, segmentIndex: 0, marker: { kind: 'range', startSeconds: 0, endSeconds: 1 } },
      { queueIndex: 0, segmentIndex: 1, marker: { kind: 'range', startSeconds: 2, endSeconds: 3 } },
      { queueIndex: 0, segmentIndex: 2, marker: { kind: 'range', startSeconds: 4, endSeconds: 5 } },
    ]
    const last = pool[0]
    const picked = pickRandomTheaterSegment(pool, last)
    assert.equal(picked.queueIndex, 0)
    assert.notEqual(picked.segmentIndex, last.segmentIndex)
  })
})

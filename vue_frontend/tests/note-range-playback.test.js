import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import {
  attachNoteRangePlaybackWatcher,
  filterValidNoteRanges,
  isVideoTimeWithinRandomSegmentStart,
  resolveTheaterSegmentRanges,
  SEGMENT_NEAR_END_PRELOAD_SECONDS,
} from '../src/lib/note-range-playback.js'

describe('note-range-playback', () => {
  it('resolveTheaterSegmentRanges prefers preset segments', () => {
    const ranges = resolveTheaterSegmentRanges({
      presetSegments: [{ startSeconds: 5, endSeconds: 15 }],
      playSegmentsOnly: false,
      noteMarkers: [{ kind: 'range', startSeconds: 0, endSeconds: 3 }],
    })
    assert.equal(ranges?.length, 1)
    assert.equal(ranges[0].startSeconds, 5)
  })

  it('resolveTheaterSegmentRanges uses note ranges when playSegmentsOnly', () => {
    const ranges = resolveTheaterSegmentRanges({
      playSegmentsOnly: true,
      noteMarkers: [
        { kind: 'range', startSeconds: 1, endSeconds: 4 },
        { kind: 'point', seconds: 9 },
      ],
    })
    assert.equal(ranges?.length, 1)
    assert.equal(ranges[0].endSeconds, 4)
  })

  it('SEGMENT_NEAR_END_PRELOAD_SECONDS is positive', () => {
    assert.ok(SEGMENT_NEAR_END_PRELOAD_SECONDS > 0)
  })

  it('isVideoTimeWithinRandomSegmentStart rejects time past segment end', () => {
    const marker = { kind: 'range', startSeconds: 16, endSeconds: 60 }
    assert.equal(isVideoTimeWithinRandomSegmentStart({ currentTime: 59.95 }, marker), false)
    assert.equal(isVideoTimeWithinRandomSegmentStart({ currentTime: 16.1 }, marker), true)
  })

  it('waits for seeked before observing segment completion', async () => {
    class FakeVideo extends EventTarget {
      constructor() {
        super()
        this._currentTime = 90
        this.seeking = false
        this.playCalls = 0
        this.pauseCalls = 0
      }

      get currentTime() {
        return this._currentTime
      }

      set currentTime(value) {
        this._currentTime = value
        this.seeking = true
      }

      play() {
        this.playCalls += 1
        return Promise.resolve()
      }

      pause() {
        this.pauseCalls += 1
      }

      completeSeek() {
        this.seeking = false
        this.dispatchEvent(new Event('seeked'))
      }

      tick(value) {
        this._currentTime = value
        this.dispatchEvent(new Event('timeupdate'))
      }
    }

    const video = new FakeVideo()
    let finished = 0
    const detach = attachNoteRangePlaybackWatcher(
      video,
      [{ kind: 'range', startSeconds: 10, endSeconds: 20 }],
      {
        onAllRangesFinished: () => {
          finished += 1
        },
      }
    )

    video.tick(20)
    assert.equal(finished, 0)
    assert.equal(video.playCalls, 0)

    video.completeSeek()
    assert.equal(video.playCalls, 1)
    video.tick(10.2)
    video.tick(19.9)
    assert.equal(finished, 1)
    detach()
  })

  it('filters valid range markers', () => {
    assert.deepEqual(
      filterValidNoteRanges([
        { kind: 'range', startSeconds: 10, endSeconds: 20 },
        { kind: 'point', seconds: 5 },
        { kind: 'range', startSeconds: 30, endSeconds: 30 },
      ]),
      [{ kind: 'range', startSeconds: 10, endSeconds: 20 }]
    )
  })
})

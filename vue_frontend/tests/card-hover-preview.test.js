import assert from 'node:assert/strict'
import { describe, it, beforeEach } from 'node:test'
import {
  CARD_PREVIEW_MAX_CONCURRENT,
  WALL_PREVIEW_MAX_CONCURRENT,
  getActivePreviewCount,
  registerPreviewEvictionHandler,
  resetPreviewSlotsForTests,
  tryAcquirePreviewSlot,
  waitForPreviewSlot,
} from '../src/lib/card-hover-preview-session.js'
import {
  buildPreviewSegmentStarts,
  buildPreviewSegments,
  isHlsUrl,
  nextPreviewSegmentIndex,
  pausePreviewPlayback,
  previewSegmentIndexAt,
  resolvePreviewPlaybackTime,
  resumePreviewPlayback,
} from '../src/lib/media-preview-player.js'

describe('card hover preview session', () => {
  beforeEach(() => {
    resetPreviewSlotsForTests()
  })

  it('allows up to six concurrent preview slots', () => {
    assert.equal(CARD_PREVIEW_MAX_CONCURRENT, 6)
    for (const id of ['A', 'B', 'C', 'D', 'E', 'F']) {
      assert.equal(tryAcquirePreviewSlot(id), true)
    }
    assert.equal(getActivePreviewCount(), 6)
    assert.equal(tryAcquirePreviewSlot('G'), true)
    assert.equal(getActivePreviewCount(), 6)
  })

  it('evicts oldest preview in fifo order when full', () => {
    const evicted = []
    for (const id of ['A', 'B', 'C', 'D', 'E', 'F']) {
      registerPreviewEvictionHandler(id, () => evicted.push(id))
      tryAcquirePreviewSlot(id)
    }
    registerPreviewEvictionHandler('G', () => evicted.push('G'))
    tryAcquirePreviewSlot('G')
    assert.deepEqual(evicted, ['A'])
    assert.equal(tryAcquirePreviewSlot('A'), true)
    assert.equal(getActivePreviewCount(), 6)
  })

  it('waitForPreviewSlot preempts oldest when already at capacity', async () => {
    const evicted = []
    for (const id of ['A', 'B', 'C', 'D', 'E', 'F']) {
      registerPreviewEvictionHandler(id, () => evicted.push(id))
      tryAcquirePreviewSlot(id)
    }
    const pending = waitForPreviewSlot('H', { timeoutMs: 2000 })
    assert.equal(await pending, true)
    assert.deepEqual(evicted, ['A'])
    assert.equal(getActivePreviewCount(), 6)
  })

  it('allows twenty-eight concurrent wall previews', () => {
    assert.equal(WALL_PREVIEW_MAX_CONCURRENT, 28)
    for (let index = 0; index < WALL_PREVIEW_MAX_CONCURRENT; index += 1) {
      assert.equal(tryAcquirePreviewSlot(`W${index}`, WALL_PREVIEW_MAX_CONCURRENT), true)
    }
    assert.equal(getActivePreviewCount(), 28)
    assert.equal(tryAcquirePreviewSlot('W-extra', WALL_PREVIEW_MAX_CONCURRENT), true)
    assert.equal(getActivePreviewCount(), 28)
  })
})

describe('media preview player helpers', () => {
  it('detects hls urls', () => {
    assert.equal(isHlsUrl('https://cdn.example/master.m3u8'), true)
    assert.equal(isHlsUrl('https://cdn.example/stream.m3u8?token=1'), true)
    assert.equal(isHlsUrl('https://cdn.example/video.mp4'), false)
  })

  it('builds eight distributed three-second preview segments', () => {
    assert.deepEqual(buildPreviewSegmentStarts(600), [48, 120, 192, 264, 336, 408, 480, 552])
    assert.deepEqual(buildPreviewSegmentStarts(10), [0.8, 2, 3.2, 4.4, 5.6, 6.8, 7])
    assert.deepEqual(buildPreviewSegmentStarts(0), [])
  })

  it('cuts a long video into eight separate five-minute slices', () => {
    const segments = buildPreviewSegments(6000, undefined, 300)
    assert.equal(segments.length, 8)
    assert.deepEqual(
      segments.map((segment) => segment.start),
      [480, 1200, 1920, 2640, 3360, 4080, 4800, 5520]
    )
    assert.ok(segments.every((segment) => segment.end - segment.start === 300))
  })

  it('keeps playback inside highlight slices and jumps across the gaps', () => {
    const segments = [
      { start: 48, end: 51 },
      { start: 120, end: 123 },
    ]
    assert.equal(previewSegmentIndexAt(segments, 49), 0)
    assert.equal(previewSegmentIndexAt(segments, 10), -1)
    assert.equal(resolvePreviewPlaybackTime(segments, 49), null)
    assert.equal(resolvePreviewPlaybackTime(segments, 0), 48)
    assert.equal(resolvePreviewPlaybackTime(segments, 80), 120)
    assert.equal(resolvePreviewPlaybackTime(segments, 130), 123)
  })

  it('repeats preview segments only when asked', () => {
    assert.equal(nextPreviewSegmentIndex(0, 8, false), 0)
    assert.equal(nextPreviewSegmentIndex(7, 8, false), 7)
    assert.equal(nextPreviewSegmentIndex(8, 8, false), -1)
    assert.equal(nextPreviewSegmentIndex(8, 8, true), 0)
    assert.equal(nextPreviewSegmentIndex(9, 8, true), 1)
    assert.equal(nextPreviewSegmentIndex(0, 0, true), -1)
  })

  it('pauses preview decoding and resumes from the same element', async () => {
    let stopped = 0
    let started = 0
    const video = {
      paused: false,
      pause() {
        this.paused = true
      },
      play() {
        this.paused = false
        return Promise.resolve()
      },
    }
    video.__nassavCardPreviewHls = {
      stopLoad() {
        stopped += 1
      },
      startLoad() {
        started += 1
      },
    }

    pausePreviewPlayback(video)
    assert.equal(video.paused, true)
    assert.equal(stopped, 1)
    await resumePreviewPlayback(video)
    assert.equal(video.paused, false)
    assert.equal(started, 1)
  })
})

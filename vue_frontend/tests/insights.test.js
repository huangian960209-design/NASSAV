import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  trackInsightsVideo,
  configureInsightsTransport,
  flushInsights,
  recordInsight,
  setInsightsConfiguration,
  setPrivateViewing,
} from '../src/lib/insights-collector.js'
import { recordLibraryResponse } from '../src/lib/insights-library-events.js'

function fixture() {
  const video = new EventTarget()
  Object.assign(video, {
    currentTime: 0,
    playbackRate: 1,
    readyState: 4,
    paused: true,
    seeking: false,
    loop: false,
  })
  let clock = 0
  const events = []
  let allowed = true
  const stop = trackInsightsVideo(
    video,
    'TEST',
    (kind, target, payload) => events.push({ kind, target, payload }),
    () => allowed,
    () => clock
  )
  const fire = (kind) => video.dispatchEvent(new Event(kind))
  const advance = (wall, position) => {
    clock += wall * 1000
    video.currentTime = position
    fire('timeupdate')
  }
  return {
    video,
    events,
    stop,
    fire,
    advance,
    allow: (value) => {
      allowed = value
    },
  }
}

test('counts continuous playback while excluding buffering, pauses and seeks', () => {
  const f = fixture()
  f.fire('playing')
  f.advance(10, 10)
  f.fire('waiting')
  f.advance(10, 10)
  f.fire('playing')
  f.advance(5, 15)
  f.video.seeking = true
  f.video.currentTime = 90
  f.fire('seeking')
  f.video.seeking = false
  f.video.paused = false
  f.fire('seeked')
  f.advance(5, 95)
  f.fire('pause')
  f.advance(100, 95)
  f.stop()
  assert.equal(
    f.events.reduce((sum, e) => sum + (e.payload.elapsed || 0), 0),
    20
  )
  assert.equal(f.events.find((e) => e.kind === 'SEEK').payload.skipped, 75)
})

test('speed changes split samples and time jumps do not become watch duration', () => {
  const f = fixture()
  f.fire('playing')
  f.advance(5, 5)
  f.video.playbackRate = 2
  f.fire('ratechange')
  f.advance(5, 15)
  f.advance(1, 500)
  f.stop()
  const intervals = f.events.filter((e) => e.payload.elapsed)
  assert.deepEqual(
    intervals.map((e) => e.payload.rate),
    [1, 2]
  )
  assert.equal(
    intervals.reduce((sum, e) => sum + e.payload.elapsed, 0),
    10
  )
})

test('private viewing discards pending intervals rather than recording after resume', () => {
  const f = fixture()
  f.fire('playing')
  f.advance(5, 5)
  f.allow(false)
  f.advance(5, 10)
  f.allow(true)
  f.advance(5, 15)
  f.stop()
  assert.equal(
    f.events.reduce((sum, e) => sum + (e.payload.elapsed || 0), 0),
    5
  )
})

test('failed batches retry identical event IDs and a generation change drops queued data', async () => {
  setPrivateViewing(false)
  setInsightsConfiguration({ enabled: true, generation: 10 })
  const batches = []
  configureInsightsTransport(async (payload) => {
    batches.push(payload)
    if (batches.length === 1) throw { httpStatus: 503 }
  })
  recordInsight('PLAY', 'TEST')
  await flushInsights()
  await flushInsights()
  assert.equal(batches[0].events[0].id, batches[1].events[0].id)
  recordInsight('PLAY', 'TEST')
  setInsightsConfiguration({ enabled: true, generation: 11 })
  await flushInsights()
  assert.equal(batches.length, 2)
  setPrivateViewing(true)
  recordInsight('PLAY', 'TEST')
  await flushInsights()
  assert.equal(batches.length, 2)
  setPrivateViewing(false)
})

test('library analytics records successful actions without notes or search terms', () => {
  const events = []
  const emit = (...args) => events.push(args)
  recordLibraryResponse(
    {
      url: '/resource/TEST/status',
      method: 'patch',
      data: JSON.stringify({ is_favorite: true, user_note: 'private' }),
    },
    {},
    emit
  )
  recordLibraryResponse({ url: '/resources', params: { search: 'private query' } }, {}, emit)
  recordLibraryResponse({ url: '/insights/settings', method: 'patch' }, {}, emit)
  assert.deepEqual(events, [['FAVORITE', 'TEST'], ['SEARCH']])
})

test('throttled timeupdate never creates an oversized batch interval', () => {
  const f = fixture()
  f.fire('playing')
  f.advance(14, 14)
  f.advance(25, 39)
  f.stop()
  assert.ok(f.events.every((event) => (event.payload.elapsed || 0) <= 30))
  assert.equal(
    f.events.reduce((sum, e) => sum + (e.payload.elapsed || 0), 0),
    39
  )
})

test('reopening a player creates a separate session and removes old listeners', () => {
  const f = fixture()
  f.fire('playing')
  f.advance(5, 5)
  f.stop()
  const count = f.events.length
  f.advance(5, 10)
  assert.equal(f.events.length, count)
})

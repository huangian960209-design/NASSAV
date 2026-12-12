import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  activeSubtitleJob,
  installSubtitleTracks,
  selectSubtitle,
  subtitleUrl,
  styleSubtitleCues,
} from '../src/lib/subtitles.js'

test('subtitle URLs encode target, language and cache version', () => {
  assert.equal(subtitleUrl('x:12', 'zh-TW', 9), '/nassav/api/subtitles/x%3A12/zh-TW.vtt?v=9')
  assert.ok(subtitleUrl('../a', 'ja').includes('..%2Fa'))
})

test('tracks preserve the video and can switch language or turn off', () => {
  const nodes = []
  const video = {
    currentTime: 123,
    ownerDocument: {
      createElement: () => ({
        dataset: {},
        track: {},
        remove() {
          nodes.splice(nodes.indexOf(this), 1)
        },
      }),
    },
    querySelectorAll: () => [...nodes],
    append: (node) => nodes.push(node),
  }
  installSubtitleTracks(
    video,
    'TEST-001',
    [
      { language: 'ja', label: '日本語' },
      { language: 'zh-TW', label: '繁中' },
    ],
    'ja'
  )
  assert.deepEqual(
    nodes.map((node) => node.track.mode),
    ['showing', 'disabled']
  )
  selectSubtitle(video, 'zh-TW')
  assert.deepEqual(
    nodes.map((node) => node.track.mode),
    ['disabled', 'showing']
  )
  selectSubtitle(video, '')
  assert.ok(nodes.every((node) => node.track.mode === 'disabled'))
  installSubtitleTracks(video, 'x:2', [{ language: 'en', label: 'English' }])
  assert.equal(nodes.length, 1)
  assert.equal(video.currentTime, 123)
})

test('poll only active subtitle jobs', () => {
  for (const state of ['queued', 'running', 'cancelling']) assert.ok(activeSubtitleJob({ state }))
  for (const state of ['done', 'failed', 'cancelled']) assert.ok(!activeSubtitleJob({ state }))
  assert.ok(!activeSubtitleJob(null))
})

test('cue layout constrains width and keeps original text and times', () => {
  const cue = { text: '完整詞語\n第二行', startTime: 3, endTime: 9 }
  styleSubtitleCues({ cues: [cue] })
  assert.equal(cue.size, 78)
  assert.equal(cue.position, 50)
  assert.equal(cue.positionAlign, 'center')
  assert.equal(cue.line, 90)
  assert.equal(cue.text, '完整詞語\n第二行')
  assert.equal(cue.startTime, 3)
  assert.equal(cue.endTime, 9)
})

test('replacement keeps old cues until load, discards failed and stale loads', () => {
  const nodes = []
  const video = {
    currentTime: 123,
    ownerDocument: {
      createElement: () => {
        const events = {}
        return {
          dataset: {},
          track: {},
          addEventListener: (event, fn) => {
            events[event] = fn
          },
          fire: (event) => events[event]?.(),
          remove() {
            const i = nodes.indexOf(this)
            if (i >= 0) nodes.splice(i, 1)
          },
        }
      },
    },
    querySelectorAll: (selector) =>
      nodes.filter((n) =>
        selector.includes('pending') ? n.dataset.nassavPending : n.dataset.nassavSubtitle
      ),
    append: (n) => nodes.push(n),
  }
  installSubtitleTracks(video, 'A', [{ language: 'ja', version: 1 }], 'ja')
  const old = nodes[0]
  installSubtitleTracks(video, 'A', [{ language: 'ja', version: 2 }], 'ja')
  assert.ok(nodes.includes(old))
  nodes[1].fire('error')
  assert.deepEqual(nodes, [old])
  installSubtitleTracks(video, 'A', [{ language: 'ja', version: 3 }], 'ja')
  const stale = nodes[1]
  installSubtitleTracks(video, 'A', [{ language: 'ja', version: 4 }], 'ja')
  stale.fire('load')
  assert.ok(nodes.includes(old))
  nodes[1].fire('load')
  assert.ok(!nodes.includes(old))
  assert.equal(video.currentTime, 123)
})

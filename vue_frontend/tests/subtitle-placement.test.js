import assert from 'node:assert/strict'
import { test } from 'node:test'
import { placeSubtitlePanel, syncReelSubtitlePanel } from '../src/lib/subtitle-placement.js'

test('theater subtitle controls overlay the host without taking video layout space', () => {
  const calls = []
  const host = { append: (node) => calls.push(node) }
  const holder = {}
  const video = {
    closest: (selector) => (selector === '.reel-root' ? null : host),
    after: () => assert.fail('must not insert beside video'),
  }
  assert.equal(placeSubtitlePanel(video, holder), true)
  assert.deepEqual(calls, [holder])
  assert.match(holder.className, /absolute/)
  assert.match(holder.className, /bg-secondary/)
})

test('resource detail keeps full subtitle management below the player', () => {
  const holder = {}
  let inserted
  const wrapper = {
    matches: () => true,
    after: (node) => {
      inserted = node
    },
  }
  const video = {
    closest: (selector) => (selector.startsWith('.theater-video-stage,') ? wrapper : null),
  }
  assert.equal(placeSubtitlePanel(video, holder), false)
  assert.equal(inserted, holder)
  assert.equal(holder.className, 'w-full min-w-0')
})

test('shared theater player classes outside an overlay keep the full management panel', () => {
  let placed
  const stage = {
    after: (node) => {
      placed = node
    },
  }
  const holder = {}
  const video = {
    closest: (selector) =>
      selector.includes('.theater-overlay') || selector === '.reel-root' ? null : stage,
    after: () => assert.fail('management must be placed outside the video shell'),
  }
  assert.equal(placeSubtitlePanel(video, holder), false)
  assert.equal(placed, holder)
  assert.doesNotMatch(holder.className, /absolute/)
})

test('random playback subtitles appear only in settings for the active pooled video', () => {
  let sheet = null
  let current = 'true'
  const holder = {}
  const parent = () => ({
    append(node) {
      node.parentElement = this
    },
  })
  const reel = { ...parent(), querySelector: () => sheet }
  const video = { closest: () => reel, getAttribute: () => current }
  assert.equal(placeSubtitlePanel(video, holder), true)
  assert.equal(holder.hidden, true)
  assert.doesNotMatch(holder.className, /absolute/)
  syncReelSubtitlePanel(video, holder, reel)
  assert.equal(holder.hidden, true)
  sheet = parent()
  syncReelSubtitlePanel(video, holder, reel)
  assert.equal(holder.hidden, false)
  assert.equal(holder.parentElement, sheet)
  current = undefined
  syncReelSubtitlePanel(video, holder, reel)
  assert.equal(holder.hidden, true)
  assert.equal(holder.parentElement, reel)
  current = 'true'
  sheet = null
  syncReelSubtitlePanel(video, holder, reel)
  assert.equal(holder.hidden, true)
  sheet = parent()
  syncReelSubtitlePanel(video, holder, reel)
  assert.equal(holder.hidden, false)
  assert.equal(holder.parentElement, sheet)
})

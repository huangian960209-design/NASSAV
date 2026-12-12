import assert from 'node:assert/strict'
import { test } from 'node:test'
import { ensureSubtitleOverlay, removeSubtitleOverlay } from '../src/lib/subtitle-overlay.js'

test('overlay uses the video center, follows cues and switches exclusively to native fullscreen', () => {
  const element = () => ({
    style: {},
    setAttribute() {},
    append(child) {
      this.child = child
    },
    remove() {
      this.removed = true
    },
    addEventListener() {},
    removeEventListener() {},
  })
  const parent = element()
  const document = {
    defaultView: { getComputedStyle: () => ({ position: 'static' }) },
    createElement: element,
    addEventListener() {},
    removeEventListener() {},
    fullscreenElement: null,
  }
  const track = {
    mode: 'disabled',
    activeCues: [{ text: '兩字\n不等長的第二行' }],
    addEventListener() {},
    removeEventListener() {},
  }
  const node = { dataset: { nassavSubtitle: 'zh-TW' }, track, addEventListener() {} }
  const video = {
    ...element(),
    parentElement: parent,
    ownerDocument: document,
    offsetLeft: 17,
    offsetTop: 10,
    clientWidth: 1286,
    clientHeight: 724,
    querySelectorAll: () => [node],
  }
  const renderer = ensureSubtitleOverlay(video)
  renderer.refresh('zh-TW')
  const overlay = parent.child
  assert.equal(overlay.style.left, '660px')
  assert.equal(parseFloat(overlay.style.width), 1286 * 0.78)
  assert.equal(track.mode, 'hidden')
  assert.equal(overlay.child.textContent, '兩字\n不等長的第二行')
  document.fullscreenElement = video
  renderer.refresh('zh-TW')
  assert.equal(track.mode, 'showing')
  assert.equal(overlay.hidden, true)
  document.fullscreenElement = null
  renderer.refresh('')
  assert.equal(track.mode, 'disabled')
  assert.equal(overlay.hidden, true)
  removeSubtitleOverlay(video)
  assert.equal(overlay.removed, true)
})

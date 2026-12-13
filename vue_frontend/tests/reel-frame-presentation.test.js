import assert from 'node:assert/strict'
import { it } from 'node:test'
import { holdReelFrame, presentReelFrame } from '../src/lib/reel-frame-presentation.js'

class Video extends EventTarget {
  style = {}
  readyState = 3
  seeking = false
  currentTime = 120
  callbacks = []
  hasAttribute(name) {
    return name === 'data-reel-role'
  }
  requestVideoFrameCallback(callback) {
    this.callbacks.push(callback)
    return this.callbacks.length
  }
  cancelVideoFrameCallback() {}
}

function drawableVideo() {
  const video = new Video()
  video.src = '/clip-a.mp4'
  video.videoWidth = 1920
  video.videoHeight = 1080
  video.style.top = '600px'
  video.style.height = '600px'
  video.canvases = []
  video.parentElement = {
    appendChild(canvas) {
      video.canvases.push(canvas)
    },
  }
  video.ownerDocument = {
    createElement() {
      return {
        style: {},
        draws: 0,
        setAttribute() {},
        remove() {
          this.removed = true
        },
        getContext() {
          return {
            drawImage: () => {
              this.draws++
            },
          }
        },
      }
    },
  }
  return video
}

it('preserves the last frame over a same-video seek instead of exposing black', () => {
  const video = drawableVideo()
  holdReelFrame(video)
  const canvas = video.canvases[0]
  assert.equal(canvas.draws, 1)
  assert.equal(canvas.style.visibility, '')
  assert.equal(canvas.style.top, '600px')
  assert.equal(canvas.width, 1280)
  presentReelFrame(video)
  video.callbacks.at(-1)(0, { mediaTime: 120 })
  assert.equal(canvas.style.visibility, 'hidden')
  holdReelFrame(video)
  assert.equal(canvas.style.visibility, '')
  assert.equal(video.style.visibility, 'hidden')
})

it('removes the frozen frame when a pool player is assigned another video', () => {
  const video = drawableVideo()
  holdReelFrame(video)
  const oldCanvas = video.canvases[0]
  holdReelFrame(video, true)
  assert.equal(oldCanvas.removed, true)
  video.src = '/clip-b.mp4'
  holdReelFrame(video)
  assert.equal(video.canvases.length, 1)
  assert.equal(video.style.visibility, 'hidden')
})

it('keeps the old frame hidden until the target frame is presented', () => {
  const video = new Video()
  holdReelFrame(video)
  presentReelFrame(video)
  assert.equal(video.style.visibility, 'hidden')
  video.callbacks.at(-1)(0, { mediaTime: 120 })
  assert.equal(video.style.visibility, '')
})

it('does not reveal a recycled player from a stale frame callback', () => {
  const video = new Video()
  holdReelFrame(video)
  presentReelFrame(video)
  const old = video.callbacks.at(-1)
  holdReelFrame(video)
  video.currentTime = 240
  presentReelFrame(video)
  old(0, { mediaTime: 120 })
  assert.equal(video.style.visibility, 'hidden')
  video.callbacks.at(-1)(0, { mediaTime: 240 })
  assert.equal(video.style.visibility, '')
})

it('hides on seek and waits for the new decoded frame', () => {
  const video = new Video()
  holdReelFrame(video)
  video.seeking = true
  presentReelFrame(video)
  assert.equal(video.callbacks.length, 0)
  video.seeking = false
  video.dispatchEvent(new Event('seeked'))
  video.callbacks.at(-1)(0, { mediaTime: 120 })
  assert.equal(video.style.visibility, '')
  video.seeking = true
  video.dispatchEvent(new Event('seeking'))
  assert.equal(video.style.visibility, 'hidden')
})

it('does not hide ordinary non-reel video players', () => {
  const video = new Video()
  video.hasAttribute = () => false
  holdReelFrame(video)
  presentReelFrame(video)
  assert.equal(video.style.visibility, undefined)
  assert.equal(video.callbacks.length, 0)
})

it('fallback waits two paint opportunities and does not reveal during a new seek', () => {
  const previous = globalThis.requestAnimationFrame
  const paints = []
  globalThis.requestAnimationFrame = (callback) => paints.push(callback)
  try {
    const video = new Video()
    video.requestVideoFrameCallback = undefined
    holdReelFrame(video)
    presentReelFrame(video)
    paints.shift()()
    assert.equal(video.style.visibility, 'hidden')
    video.seeking = true
    paints.shift()()
    assert.equal(video.style.visibility, 'hidden')
    video.seeking = false
    video.dispatchEvent(new Event('seeked'))
    paints.shift()()
    paints.shift()()
    assert.equal(video.style.visibility, '')
  } finally {
    if (previous) globalThis.requestAnimationFrame = previous
    else delete globalThis.requestAnimationFrame
  }
})

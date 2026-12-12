import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import {
  cancelTheaterVideoLoad,
  isSameTheaterStreamUrl,
  prepareTheaterVideoStream,
  prepareTheaterVideoStreamAtTime,
  releaseTheaterVideo,
  theaterStreamIdentity,
  videoElementStreamUrl,
  waitForVideoFrame,
  waitForVideoLoadedMetadata,
  waitForVideoCanPlay,
  waitForVideoSeeked,
} from '../src/lib/theater-stream-prepare.js'

describe('theater-stream-prepare', () => {
  it('closing during metadata, decode or seek aborts pending waits', async () => {
    const previous = globalThis.HTMLMediaElement
    globalThis.HTMLMediaElement = { HAVE_FUTURE_DATA: 3 }
    try {
      for (const wait of [waitForVideoLoadedMetadata, waitForVideoCanPlay, waitForVideoSeeked]) {
        const video = new EventTarget()
        Object.assign(video, {
          readyState: 0,
          seeking: true,
          pause() {},
          load() {},
          removeAttribute() {},
        })
        const pending = wait(video)
        const rejected = assert.rejects(pending, { name: 'AbortError' })
        cancelTheaterVideoLoad(video)
        await rejected
      }
    } finally {
      globalThis.HTMLMediaElement = previous
    }
  })

  it('videoElementStreamUrl prefers currentSrc', () => {
    assert.equal(
      videoElementStreamUrl({ currentSrc: 'https://a/stream', src: 'https://b/stream' }),
      'https://a/stream'
    )
  })

  it('isSameTheaterStreamUrl compares resolved URLs', () => {
    const video = { currentSrc: 'https://host/api/stream/ABC', src: '' }
    assert.equal(isSameTheaterStreamUrl(video, 'https://host/api/stream/ABC'), true)
    assert.equal(isSameTheaterStreamUrl(video, 'https://host/other'), false)
  })

  it('does not finish preload before the target seek can play', async () => {
    const previousMediaElement = globalThis.HTMLMediaElement
    globalThis.HTMLMediaElement = { HAVE_FUTURE_DATA: 3 }

    class FakeVideo extends EventTarget {
      constructor() {
        super()
        this.currentSrc = 'https://host/api/stream/ABC'
        this.src = this.currentSrc
        this.readyState = 1
        this._currentTime = 80
        this.seeking = false
        this.pauseCalls = 0
      }

      get currentTime() {
        return this._currentTime
      }

      set currentTime(value) {
        this._currentTime = value
        this.seeking = true
      }

      load() {}

      pause() {
        this.pauseCalls += 1
      }
    }

    try {
      const video = new FakeVideo()
      let prepared = false
      const preparing = prepareTheaterVideoStreamAtTime(video, video.currentSrc, 10).then(() => {
        prepared = true
      })

      await Promise.resolve()
      assert.equal(prepared, false)
      assert.equal(video.pauseCalls, 0)

      video.seeking = false
      video.dispatchEvent(new Event('seeked'))
      await Promise.resolve()
      assert.equal(prepared, false)

      video.readyState = 3
      video.dispatchEvent(new Event('canplay'))
      await preparing
      assert.equal(prepared, true)
      assert.equal(video.currentTime, 10)
      assert.equal(video.pauseCalls, 1)
    } finally {
      globalThis.HTMLMediaElement = previousMediaElement
    }
  })

  it('waitForVideoFrame resolves only after a decoded frame', async () => {
    let callback = null
    const video = {
      requestVideoFrameCallback(fn) {
        callback = fn
        return 1
      },
      cancelVideoFrameCallback() {},
    }

    let resolved = false
    const waiting = waitForVideoFrame(video, 1000).then(() => {
      resolved = true
    })
    await Promise.resolve()
    assert.equal(resolved, false)

    callback()
    await waiting
    assert.equal(resolved, true)
  })

  it('reads the avid and cue from a reel stream url', () => {
    assert.deepEqual(
      theaterStreamIdentity(
        'https://host/nassav/api/downloads/ABC-123/stream?lookahead=60&cue=12.5'
      ),
      { avid: 'ABC-123', cue: 12.5 }
    )
    assert.equal(theaterStreamIdentity('https://host/other'), null)
  })

  it('releaseTheaterVideo drops the open stream', () => {
    const calls = []
    const video = {
      pause() {
        calls.push('pause')
      },
      removeAttribute(name) {
        calls.push(name)
      },
      srcObject: null,
      load() {
        calls.push('load')
      },
    }
    releaseTheaterVideo(video)
    assert.deepEqual(calls, ['pause', 'src', 'load'])
  })

  it('cancelTheaterVideoLoad can be reused for the next clip', async () => {
    const video = {
      readyState: 0,
      src: 'https://host/old',
      currentSrc: 'https://host/old',
      srcObject: null,
      pause() {},
      removeAttribute(name) {
        if (name === 'src') {
          this.src = ''
          this.currentSrc = ''
        }
      },
      load() {},
      addEventListener() {},
      removeEventListener() {},
    }
    cancelTheaterVideoLoad(video)
    video.readyState = 1
    await prepareTheaterVideoStream(video, 'https://host/new')
    assert.equal(video.src, 'https://host/new')
  })

  it('does not reopen a stream after the element was released', async () => {
    const video = {
      readyState: 0,
      src: '',
      srcObject: null,
      loadCalls: 0,
      pause() {},
      removeAttribute() {},
      load() {
        this.loadCalls += 1
      },
      addEventListener() {},
      removeEventListener() {},
    }
    releaseTheaterVideo(video)
    const loadsAfterRelease = video.loadCalls
    await prepareTheaterVideoStream(video, 'https://host/api/stream/ABC')
    assert.equal(video.loadCalls, loadsAfterRelease)
    assert.equal(video.src, '')
  })
})

// Keep recycled reel players hidden until the new seek has a presentable frame.
const states = new WeakMap()

function stateFor(video) {
  if (!video?.hasAttribute?.('data-reel-role')) return null
  let state = states.get(video)
  if (!state) {
    state = { version: 0, frame: null, timer: null, canvas: null, observer: null, source: '' }
    states.set(video, state)
    video.addEventListener('loadstart', () => holdReelFrame(video))
    video.addEventListener('seeking', () => holdReelFrame(video))
    for (const event of ['seeked', 'loadeddata', 'playing']) {
      video.addEventListener(event, () => presentReelFrame(video))
    }
  }
  return state
}

function sourceOf(video) {
  return video.getAttribute?.('src') || video.src || video.currentSrc || ''
}

function snapshot(video, state) {
  if (!video.parentElement || video.readyState < 2 || !video.videoWidth || !video.videoHeight) return false
  try {
    if (!state.canvas) {
      state.canvas = video.ownerDocument.createElement('canvas')
      state.canvas.setAttribute('aria-hidden', 'true')
      Object.assign(state.canvas.style, { position: 'absolute', left: '0', width: '100%', objectFit: 'contain', pointerEvents: 'none', zIndex: '2', visibility: 'hidden' })
      video.parentElement.appendChild(state.canvas)
      const position = () => {
        if (state.canvas) Object.assign(state.canvas.style, { top: video.style.top, height: video.style.height })
      }
      position()
      if (typeof MutationObserver === 'function') {
        state.observer = new MutationObserver(position)
        state.observer.observe(video, { attributes: true, attributeFilter: ['style'] })
      }
    }
    const scale = Math.min(1, 1280 / Math.max(video.videoWidth, video.videoHeight))
    state.canvas.width = Math.max(1, Math.round(video.videoWidth * scale))
    state.canvas.height = Math.max(1, Math.round(video.videoHeight * scale))
    const context = state.canvas.getContext('2d')
    if (!context) return false
    context.drawImage(video, 0, 0, state.canvas.width, state.canvas.height)
    state.source = sourceOf(video)
    return true
  } catch {
    return false
  }
}

function clearSnapshot(state) {
  state.observer?.disconnect()
  state.observer = null
  state.canvas?.remove()
  state.canvas = null
  state.source = ''
}

function cancelPending(video, state) {
  if (state.frame != null) video.cancelVideoFrameCallback?.(state.frame)
  if (state.timer != null) globalThis.clearTimeout(state.timer)
  state.frame = null
  state.timer = null
}

export function holdReelFrame(video, reset = false) {
  const state = stateFor(video)
  if (!state) return
  state.version += 1
  cancelPending(video, state)
  if (reset || (state.source && state.source !== sourceOf(video))) clearSnapshot(state)
  else if (video.style.visibility !== 'hidden') snapshot(video, state)
  if (state.canvas && state.source === sourceOf(video)) state.canvas.style.visibility = ''
  video.style.visibility = 'hidden'
}

export function presentReelFrame(video) {
  const state = stateFor(video)
  if (!state || video.seeking || video.readyState < 2) return
  cancelPending(video, state)
  const version = state.version
  const reveal = () => {
    if (version !== state.version || video.seeking || video.readyState < 2) return
    cancelPending(video, state)
    video.style.visibility = ''
    snapshot(video, state)
    if (state.canvas) state.canvas.style.visibility = 'hidden'
  }
  const afterPaint = () => {
    const raf = globalThis.requestAnimationFrame || ((fn) => globalThis.setTimeout(fn, 16))
    raf(() => raf(reveal))
  }
  if (typeof video.requestVideoFrameCallback === 'function') {
    state.frame = video.requestVideoFrameCallback((_now, metadata) => {
      if (version !== state.version) return
      state.frame = null
      if (metadata && Math.abs(metadata.mediaTime - video.currentTime) > 0.25) return
      reveal()
    })
    // Some mobile browsers suppress frame callbacks for hidden/paused videos.
    // Only fall back after seek completion and two paint opportunities.
    state.timer = globalThis.setTimeout(afterPaint, 250)
  } else {
    afterPaint()
  }
}

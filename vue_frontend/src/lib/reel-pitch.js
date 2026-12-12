const nodes = new WeakMap()

let context = null
let workletReady = null
let workletFailed = false

function audioContextClass() {
  if (typeof window === 'undefined') return null
  return window.AudioContext || window.webkitAudioContext || null
}

export function resumeReelPitch() {
  const Ctx = audioContextClass()
  if (!Ctx) return null
  if (!context) context = new Ctx({ latencyHint: 'interactive' })
  if (context.state === 'suspended') void context.resume()
  return context
}

function loadWorklet(ctx) {
  if (workletFailed || !ctx.audioWorklet) {
    workletFailed = true
    return Promise.resolve(false)
  }
  if (!workletReady) {
    const url = `${import.meta.env.BASE_URL}reel-pitch-worklet.js`
    workletReady = ctx.audioWorklet
      .addModule(url)
      .then(() => true)
      .catch(() => {
        workletFailed = true
        return false
      })
  }
  return workletReady
}

export function reelPitchAttached(video) {
  return nodes.has(video)
}

function releaseElementPitch(video) {
  if (video.preservesPitch !== false) video.preservesPitch = false
  if ('webkitPreservesPitch' in video && video.webkitPreservesPitch !== false) {
    video.webkitPreservesPitch = false
  }
}

function waitUntilRunning(ctx) {
  if (ctx.state === 'running') return Promise.resolve(true)
  return new Promise((resolve) => {
    let settled = false
    const finish = (ok) => {
      if (settled) return
      settled = true
      window.clearTimeout(timer)
      resolve(Boolean(ok) && ctx.state === 'running')
    }
    const timer = window.setTimeout(() => finish(false), 200)
    void ctx.resume().then(() => finish(true)).catch(() => finish(false))
  })
}

export async function attachReelPitch(video, options = {}) {
  if (!video) return false
  if (nodes.has(video)) return true
  const ctx = resumeReelPitch()
  if (!ctx) return false
  if (ctx.state !== 'running') {
    if (!options.wait) return false
    const running = await waitUntilRunning(ctx)
    if (!running || nodes.has(video)) return nodes.has(video)
  }
  const ready = await loadWorklet(ctx)
  if (!ready) return false
  if (nodes.has(video)) return true
  try {
    const node = new AudioWorkletNode(ctx, 'reel-pitch')
    const source = ctx.createMediaElementSource(video)
    source.connect(node)
    node.connect(ctx.destination)
    nodes.set(video, node)
    releaseElementPitch(video)
    node.port.postMessage({ rate: Number(video.playbackRate) || 1 })
    return true
  } catch {
    return false
  }
}

export function setReelPitchPlaybackRate(video, rate) {
  const node = nodes.get(video)
  if (!node) return
  node.port.postMessage({ rate: Number(rate) || 1 })
}

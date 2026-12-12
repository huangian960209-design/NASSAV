/** Local-only, bounded analytics transport. No playback code awaits a request. */
let configuration = { enabled: false, generation: 0 }
let privateMode = false
let queue = []
let sending = false
let transport = null
let privacyRevision = 0

export function insightsUuid() {
  if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID()
  // HTTP LAN deployments may expose getRandomValues without randomUUID.
  const bytes = new Uint8Array(16)
  if (globalThis.crypto?.getRandomValues) globalThis.crypto.getRandomValues(bytes)
  else for (let i = 0; i < bytes.length; i += 1) bytes[i] = Math.floor(Math.random() * 256)
  bytes[6] = (bytes[6] & 15) | 64
  bytes[8] = (bytes[8] & 63) | 128
  const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('')
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`
}

export function setInsightsConfiguration(value) {
  if (configuration.generation !== value.generation || !value.enabled) queue = []
  configuration = value
}

export function setPrivateViewing(value) {
  privacyRevision += 1
  privateMode = Boolean(value)
  queue = []
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new Event('nassav:insights-privacy'))
  }
}

export function isPrivateViewing() {
  return privateMode
}

export function analyticsAllowed() {
  return Boolean(configuration.enabled && !privateMode)
}

export function insightsGeneration() {
  return configuration.generation
}

export function configureInsightsTransport(send) {
  transport = send
}

export function recordInsight(
  kind,
  target = 'library',
  payload = {},
  session = null,
  at = Date.now()
) {
  if (!analyticsAllowed()) return
  queue.push({ id: insightsUuid(), session: session || insightsUuid(), kind, target, payload, at })
  if (queue.length > 200) queue.shift()
}

export async function flushInsights(keepalive = false) {
  if (!transport || !analyticsAllowed() || sending || !queue.length) return
  sending = true
  const batch = queue.splice(0, 50)
  const generation = configuration.generation
  try {
    await transport({ events: batch, generation }, keepalive)
  } catch (error) {
    // Invalid samples must not poison the queue; transient failures can be retried.
    if (
      (!error?.httpStatus || error.httpStatus >= 500) &&
      analyticsAllowed() &&
      generation === configuration.generation
    ) {
      queue = [...batch, ...queue].slice(-200)
    }
  } finally {
    sending = false
  }
}

/** Observe real progress rather than time spent with an open player. */
export function trackInsightsVideo(
  video,
  target,
  emit = recordInsight,
  allowed = analyticsAllowed,
  now = () => performance.now()
) {
  const session = insightsUuid()
  let active = false
  let buffering = false
  let position = Number(video.currentTime) || 0
  let stamp = now()
  let rate = video.playbackRate || 1
  let pending = null
  let pendingAt = 0
  let generation = insightsGeneration()
  let privacy = privacyRevision

  function flush(kind = 'HEARTBEAT', extra = {}) {
    if (allowed())
      emit(kind, target, { ...(pending || {}), ...extra }, session, pendingAt || Date.now())
    pending = null
    pendingAt = 0
  }

  function sample() {
    const current = Number(video.currentTime) || 0
    const clock = now()
    if (!allowed() || generation !== insightsGeneration() || privacy !== privacyRevision) {
      pending = null
      pendingAt = 0
      generation = insightsGeneration()
      privacy = privacyRevision
    } else if (active && !video.seeking) {
      const delta = current - position
      const wall = Math.max(0, (clock - stamp) / 1000)
      if (delta < -0.1) {
        flush(video.loop ? 'LOOP' : 'SEEK')
      } else if (wall <= 30 && delta > 0 && delta <= wall * rate + 0.5) {
        if (delta / rate > 30) {
          flush()
          position = current
          stamp = clock
          return
        }
        if (pending && pending.elapsed + delta / rate > 30) flush()
        if (pending && Math.abs(pending.end - position) > 0.1) flush()
        if (!pending) pending = { start: position, end: current, elapsed: 0, rate }
        pending.end = current
        pending.elapsed += delta / rate
        pendingAt = Date.now()
        if (pending.elapsed >= 15) flush()
      } else if (delta > 0 || wall > 30) {
        flush()
      }
    }
    position = current
    stamp = clock
  }

  const handlers = {
    playing() {
      sample()
      active = true
      if (buffering) flush('BUFFER_END')
      buffering = false
      flush('PLAY')
    },
    pause() {
      sample()
      active = false
      flush('PAUSE')
    },
    waiting() {
      sample()
      active = false
      buffering = true
      flush('BUFFER_START')
    },
    seeking() {
      active = false
      flush('SEEK', { skipped: Math.max(0, video.currentTime - position) })
      position = video.currentTime
      stamp = now()
    },
    seeked() {
      position = video.currentTime
      stamp = now()
      active = !video.paused && video.readyState >= 3
    },
    ended() {
      sample()
      active = false
      flush('ENDED')
    },
    ratechange() {
      sample()
      flush('SPEED_CHANGE')
      rate = video.playbackRate || 1
    },
    timeupdate: sample,
  }
  for (const [kind, handler] of Object.entries(handlers)) video.addEventListener(kind, handler)
  function checkpoint() {
    sample()
    flush()
  }
  if (typeof window !== 'undefined') window.addEventListener('nassav:insights-flush', checkpoint)
  if (!video.paused && video.readyState >= 3) handlers.playing()
  return () => {
    sample()
    flush('EXIT')
    for (const [kind, handler] of Object.entries(handlers)) video.removeEventListener(kind, handler)
    if (typeof window !== 'undefined')
      window.removeEventListener('nassav:insights-flush', checkpoint)
  }
}

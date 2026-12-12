import { onBeforeUnmount, ref, unref, watch } from 'vue'
import { resourceApi } from '../api/index.js'
import { PROGRESS_SAVE_INTERVAL_MS } from '../lib/playback-progress.js'
import { usePlaybackInsights } from './usePlaybackInsights.js'

const RETRY_DELAYS_MS = [1000, 2000, 4000]

function readCookie(name) {
  if (typeof document === 'undefined') return ''
  const match = document.cookie.match(new RegExp(`(?:^|; )${name}=([^;]*)`))
  return match ? decodeURIComponent(match[1]) : ''
}

function isRetryable(error) {
  const status = Number(error?.httpStatus || 0)
  // Network errors / timeouts have no HTTP status; retry those and 5xx only.
  return !status || status >= 500
}

/**
 * Track and persist playback position for a video element.
 *
 * Cross-device rules: every sample carries ``client_updated_at`` (ms epoch);
 * the server ignores samples older than the stored one, so a lagging device
 * cannot overwrite newer progress. Requests are serialized (latest wins) and
 * transient failures retry with backoff.
 * @param {import('vue').MaybeRefOrGetter<string>} avidSource
 * @param {import('vue').Ref<HTMLVideoElement | null>} videoRef
 * @param {{
 *   onProgressSaved?: (payload: object) => void,
 *   save?: (target: string, payload: object) => Promise<any>,
 *   progressUrl?: (target: string) => string,
 * }} [options]
 */
export function usePlaybackProgress(avidSource, videoRef, options = {}) {
  usePlaybackInsights(avidSource, videoRef)
  const watchCounted = ref(false)
  let saveTimer = null
  let intervalId = null
  let lastSavedPosition = -1
  let inFlight = false
  let pending = null

  function buildPayload({ incrementWatch = false, reset = false } = {}) {
    const avid = unref(avidSource)
    const video = videoRef.value
    if (!avid) return null

    const payload = { client_updated_at: Date.now() }
    if (reset) {
      payload.reset_playback_position = true
    } else if (video) {
      const position = Math.floor(video.currentTime || 0)
      if (position === lastSavedPosition && !incrementWatch) return null
      payload.playback_position_seconds = position
      lastSavedPosition = position
    } else {
      return null
    }
    if (incrementWatch) payload.increment_watch_count = true
    return { avid, payload }
  }

  async function send(job) {
    for (let attempt = 0; ; attempt += 1) {
      try {
        const response = await (options.save || resourceApi.updateStatus)(job.avid, job.payload)
        options.onProgressSaved?.(response.data)
        return
      } catch (error) {
        // A newer sample is queued; it supersedes this one.
        if (pending || attempt >= RETRY_DELAYS_MS.length || !isRetryable(error)) {
          if (!pending) lastSavedPosition = -1
          return
        }
        await new Promise((resolve) => setTimeout(resolve, RETRY_DELAYS_MS[attempt]))
      }
    }
  }

  async function drain() {
    if (inFlight) return
    inFlight = true
    try {
      while (pending) {
        const job = pending
        pending = null
        await send(job)
      }
    } finally {
      inFlight = false
    }
  }

  function saveProgress(opts = {}) {
    const job = buildPayload(opts)
    if (!job) return Promise.resolve()
    if (pending?.payload.increment_watch_count) job.payload.increment_watch_count = true
    pending = job
    return drain()
  }

  /** Fire-and-forget save that survives page unload (iOS Safari pagehide). */
  function flushOnHide() {
    const job = buildPayload()
    if (!job) return
    try {
      void fetch(
        options.progressUrl?.(job.avid) ||
          `/nassav/api/resource/${encodeURIComponent(job.avid)}/status`,
        {
          method: options.progressUrl ? 'POST' : 'PATCH',
          keepalive: true,
          credentials: 'same-origin',
          headers: {
            'Content-Type': 'application/json',
            'X-CSRFToken': readCookie('csrftoken'),
          },
          body: JSON.stringify(job.payload),
        }
      ).catch(() => {
        lastSavedPosition = -1
      })
    } catch {
      lastSavedPosition = -1
    }
  }

  function onVisibilityChange() {
    if (document.visibilityState === 'hidden') flushOnHide()
  }

  function scheduleDebouncedSave() {
    if (saveTimer) clearTimeout(saveTimer)
    saveTimer = setTimeout(() => {
      void saveProgress()
    }, 2000)
  }

  function attachVideoListeners(video) {
    if (!video) return
    video.addEventListener('play', onPlay)
    video.addEventListener('pause', onPause)
    video.addEventListener('seeked', onSeeked)
    video.addEventListener('timeupdate', onTimeUpdate)
    video.addEventListener('ended', onEnded)
  }

  function detachVideoListeners(video) {
    if (!video) return
    video.removeEventListener('play', onPlay)
    video.removeEventListener('pause', onPause)
    video.removeEventListener('seeked', onSeeked)
    video.removeEventListener('timeupdate', onTimeUpdate)
    video.removeEventListener('ended', onEnded)
  }

  function onPlay() {
    if (!watchCounted.value) {
      watchCounted.value = true
      void saveProgress({ incrementWatch: true })
    }
  }

  function onPause() {
    void saveProgress()
  }

  function onSeeked() {
    void saveProgress()
  }

  function onTimeUpdate() {
    scheduleDebouncedSave()
  }

  function onEnded() {
    void saveProgress()
  }

  function startIntervalSave() {
    stopIntervalSave()
    intervalId = setInterval(() => {
      const video = videoRef.value
      if (video && !video.paused && !video.ended) void saveProgress()
    }, PROGRESS_SAVE_INTERVAL_MS)
  }

  function stopIntervalSave() {
    if (intervalId) {
      clearInterval(intervalId)
      intervalId = null
    }
  }

  if (typeof window !== 'undefined') {
    window.addEventListener('pagehide', flushOnHide)
    document.addEventListener('visibilitychange', onVisibilityChange)
  }

  watch(
    videoRef,
    (video, previous) => {
      detachVideoListeners(previous)
      watchCounted.value = false
      lastSavedPosition = -1
      if (video) {
        attachVideoListeners(video)
        startIntervalSave()
      } else {
        stopIntervalSave()
      }
    },
    { immediate: true }
  )

  watch(
    () => unref(avidSource),
    () => {
      watchCounted.value = false
      lastSavedPosition = -1
    }
  )

  onBeforeUnmount(() => {
    if (saveTimer) clearTimeout(saveTimer)
    stopIntervalSave()
    if (typeof window !== 'undefined') {
      window.removeEventListener('pagehide', flushOnHide)
      document.removeEventListener('visibilitychange', onVisibilityChange)
    }
    void saveProgress()
    detachVideoListeners(videoRef.value)
  })

  return {
    saveProgress,
    resetProgress: () => saveProgress({ reset: true }),
  }
}

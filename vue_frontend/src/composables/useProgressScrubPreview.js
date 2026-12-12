import { computed, onBeforeUnmount, ref, unref, watch } from 'vue'
import { attachPreviewSource, detachPreviewSource } from '../lib/media-preview-player.js'
import { isMobilePreviewDisabled } from '../lib/preview-device.js'
import {
  isPointerInScrubBand,
  resolveScrubDuration,
  scrubPreviewLeftPx,
  scrubRatioFromClientX,
  scrubTimeFromRatio,
  SCRUB_PREVIEW_HEIGHT_PX,
  SCRUB_PREVIEW_WIDTH_PX,
  SCRUB_SEEK_THROTTLE_MS,
  scrubTrackInsetsForWidth,
  shouldAttemptPreviewSeek,
} from '../lib/progress-scrub-preview.js'
import { formatVideoTime } from '../lib/video-seek.js'

function resolveElement(source) {
  if (!source) return null
  if (source instanceof HTMLElement) return source
  if (typeof source === 'object' && 'value' in source) {
    const inner = source.value
    return inner instanceof HTMLElement ? inner : null
  }
  return null
}

/**
 * 播放器底部進度條 hover 預覽（桌面）：不攔截原生 controls，依 host 指標位置感應。
 */
export function useProgressScrubPreview({
  streamUrl,
  duration,
  videoRef,
  hostRef,
  previewCanvasRef,
  enabled = true,
}) {
  const scrubActive = ref(false)
  const previewLoading = ref(false)
  const previewRatio = ref(0)
  const previewTimeSeconds = ref(0)
  const previewDecodedTimeSeconds = ref(0)
  const mainCurrentTimeSeconds = ref(0)
  const mainSeekedTimeSeconds = ref(0)
  const hasMainSeekResult = ref(false)
  const mainDurationSeconds = ref(0)
  const previewLeftPx = ref(0)
  const previewVideoRef = ref(null)
  const initialInsets = scrubTrackInsetsForWidth(0)
  const trackLeftInsetPx = ref(initialInsets.left)
  const trackRightInsetPx = ref(initialInsets.right)

  let boundVideo = null
  let boundHost = null
  let sourceGeneration = 0
  let sourceAttachedUrl = ''
  let sourceAttachPromise = null
  let seekThrottleUntil = 0
  let seekThrottleTimer = null
  let latestTargetTime = null
  let seekInFlight = false
  let seekListener = null
  let hostResizeObserver = null

  const canUse = computed(() => {
    if (isMobilePreviewDisabled()) return false
    return Boolean(unref(enabled))
  })

  const formattedPreviewTime = computed(() => formatVideoTime(previewTimeSeconds.value))
  const formattedPreviewDecodedTime = computed(() =>
    formatVideoTime(previewDecodedTimeSeconds.value)
  )
  const formattedMainCurrentTime = computed(() =>
    formatVideoTime(mainCurrentTimeSeconds.value)
  )
  const formattedMainSeekedTime = computed(() => formatVideoTime(mainSeekedTimeSeconds.value))
  const mainPlayheadRatio = computed(() => {
    const dur = mainDurationSeconds.value
    if (!Number.isFinite(dur) || dur <= 0) return 0
    return Math.min(1, Math.max(0, mainCurrentTimeSeconds.value / dur))
  })

  const previewBottomPx = computed(() => SCRUB_PREVIEW_HEIGHT_PX + 36)

  function clearSeekListener() {
    if (!seekListener) return
    const video = previewVideoRef.value
    if (video) video.removeEventListener('seeked', seekListener)
    seekListener = null
  }

  function clearSeekThrottleTimer() {
    if (seekThrottleTimer) {
      clearTimeout(seekThrottleTimer)
      seekThrottleTimer = null
    }
  }

  function detachSource() {
    sourceGeneration += 1
    clearSeekListener()
    clearSeekThrottleTimer()
    latestTargetTime = null
    seekInFlight = false
    sourceAttachPromise = null
    previewLoading.value = false
    const video = previewVideoRef.value
    if (video) detachPreviewSource(video)
    sourceAttachedUrl = ''
  }

  async function ensurePreviewSource() {
    const url = String(unref(streamUrl) || '').trim()
    const video = previewVideoRef.value
    if (!url || !video || !canUse.value) return false
    if (sourceAttachedUrl === url) return true
    if (sourceAttachPromise) return sourceAttachPromise

    detachSource()
    const generation = sourceGeneration
    sourceAttachPromise = (async () => {
      try {
        await attachPreviewSource(video, url)
        if (generation !== sourceGeneration) return false
        sourceAttachedUrl = url
        video.muted = true
        video.playsinline = true
        return true
      } catch {
        if (generation === sourceGeneration) detachSource()
        return false
      } finally {
        if (generation === sourceGeneration) sourceAttachPromise = null
      }
    })()
    return sourceAttachPromise
  }

  function syncTrackInsets(width) {
    const insets = scrubTrackInsetsForWidth(width)
    trackLeftInsetPx.value = insets.left
    trackRightInsetPx.value = insets.right
  }

  function applyScrubPointer(clientX, clientY, dragging = false) {
    const host = boundHost
    if (!host || !canUse.value) return
    const dur = resolveScrubDuration(boundVideo?.duration, unref(duration))
    if (dur <= 0) return
    mainDurationSeconds.value = dur
    mainCurrentTimeSeconds.value = Math.max(0, Number(boundVideo?.currentTime) || 0)

    const rect = host.getBoundingClientRect()
    syncTrackInsets(rect.width)
    const insets = {
      leftInset: trackLeftInsetPx.value,
      rightInset: trackRightInsetPx.value,
    }
    if (!dragging && !isPointerInScrubBand(clientX, clientY, rect, insets)) {
      if (scrubActive.value) hideScrubPreview()
      return
    }

    const ratio = scrubRatioFromClientX(clientX, rect, insets.leftInset, insets.rightInset)
    const targetTime = scrubTimeFromRatio(ratio, dur)
    previewRatio.value = ratio
    previewTimeSeconds.value = targetTime
    previewLeftPx.value = scrubPreviewLeftPx(
      ratio,
      rect.width,
      SCRUB_PREVIEW_WIDTH_PX,
      insets.leftInset,
      insets.rightInset
    )
    scrubActive.value = true

    schedulePreviewSeek(targetTime)
  }

  function hideScrubPreview() {
    scrubActive.value = false
    previewLoading.value = false
    latestTargetTime = null
    seekInFlight = false
    clearSeekThrottleTimer()
    clearSeekListener()
    const video = previewVideoRef.value
    if (video && !video.paused) video.pause()
  }

  function paintPreviewFrame() {
    const video = previewVideoRef.value
    const canvas = resolveElement(previewCanvasRef)
    if (!video || !canvas || video.readyState < 2) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height)
  }

  function onSeeked() {
    previewLoading.value = false
    previewDecodedTimeSeconds.value = Math.max(
      0,
      Number(previewVideoRef.value?.currentTime) || 0
    )
    paintPreviewFrame()
    clearSeekListener()
    seekInFlight = false
    const video = previewVideoRef.value
    const latest = latestTargetTime
    if (
      scrubActive.value &&
      video &&
      latest != null &&
      shouldAttemptPreviewSeek(video.currentTime, latest)
    ) {
      scheduleLatestPreviewSeek()
    }
  }

  function scheduleLatestPreviewSeek() {
    if (!scrubActive.value || seekInFlight || seekThrottleTimer) return
    const now = Date.now()
    const delay = Math.max(0, seekThrottleUntil - now)
    if (delay > 0) {
      seekThrottleTimer = setTimeout(() => {
        seekThrottleTimer = null
        void performLatestPreviewSeek()
      }, delay)
      return
    }
    void performLatestPreviewSeek()
  }

  async function performLatestPreviewSeek() {
    if (!scrubActive.value || seekInFlight) return
    const now = Date.now()
    seekThrottleUntil = now + SCRUB_SEEK_THROTTLE_MS

    const readyPromise = ensurePreviewSource()
    seekInFlight = true
    const ready = await readyPromise
    const video = previewVideoRef.value
    const targetTime = latestTargetTime
    if (!ready || !video || !scrubActive.value || targetTime == null) {
      seekInFlight = false
      return
    }

    if (!shouldAttemptPreviewSeek(video.currentTime, targetTime)) {
      paintPreviewFrame()
      previewLoading.value = false
      seekInFlight = false
      return
    }

    previewLoading.value = true
    clearSeekListener()
    seekListener = onSeeked
    video.addEventListener('seeked', seekListener, { once: true })

    try {
      video.currentTime = targetTime
    } catch {
      previewLoading.value = false
      seekInFlight = false
      clearSeekListener()
    }
  }

  function schedulePreviewSeek(targetTime) {
    latestTargetTime = targetTime
    scheduleLatestPreviewSeek()
  }

  function onPointerMove(event) {
    applyScrubPointer(event.clientX, event.clientY)
  }

  function seekMainVideoToPointer(event, dragging = false) {
    applyScrubPointer(event.clientX, event.clientY, dragging)
    const video = boundVideo
    if (!video || !scrubActive.value) return
    video.currentTime = Math.max(0, previewTimeSeconds.value)
    mainCurrentTimeSeconds.value = video.currentTime
  }

  function onPointerLeave() {
    hideScrubPreview()
  }

  function onMainVideoSeeked() {
    if (!boundVideo) return
    mainSeekedTimeSeconds.value = Math.max(0, Number(boundVideo.currentTime) || 0)
    hasMainSeekResult.value = true
  }

  function bindVideo(video) {
    if (boundVideo === video) return
    if (boundVideo) {
      boundVideo.removeEventListener('pointermove', onPointerMove)
      boundVideo.removeEventListener('pointerleave', onPointerLeave)
      boundVideo.removeEventListener('seeked', onMainVideoSeeked)
    }
    boundVideo = video
    if (!video) return
    video.addEventListener('pointermove', onPointerMove)
    video.addEventListener('pointerleave', onPointerLeave)
    video.addEventListener('seeked', onMainVideoSeeked)
  }

  function unobserveHostSize() {
    hostResizeObserver?.disconnect()
    hostResizeObserver = null
  }

  function bindHost(host) {
    if (boundHost === host) return
    if (boundHost) {
      boundHost.removeEventListener('pointermove', onPointerMove)
      boundHost.removeEventListener('pointerleave', onPointerLeave)
    }
    unobserveHostSize()
    boundHost = host
    if (!host) return
    host.addEventListener('pointermove', onPointerMove)
    host.addEventListener('pointerleave', onPointerLeave)
    syncTrackInsets(host.getBoundingClientRect().width)
    if (typeof ResizeObserver !== 'undefined') {
      hostResizeObserver = new ResizeObserver(() => {
        syncTrackInsets(host.getBoundingClientRect().width)
      })
      hostResizeObserver.observe(host)
    }
  }

  function syncBindings() {
    bindVideo(resolveElement(videoRef))
    bindHost(resolveElement(hostRef))
  }

  watch(
    () => [resolveElement(videoRef), resolveElement(hostRef), unref(streamUrl), canUse.value],
    () => {
      syncBindings()
      if (!canUse.value || !unref(streamUrl)) {
        hideScrubPreview()
        detachSource()
      }
    },
    { immediate: true, flush: 'post' }
  )

  watch(
    () => String(unref(streamUrl) || '').trim(),
    (url, prev) => {
      if (url !== prev) {
        hideScrubPreview()
        detachSource()
      }
    }
  )

  if (typeof window !== 'undefined') {
    window.addEventListener('pointermove', onPointerMove, { capture: true, passive: true })
  }

  onBeforeUnmount(() => {
    if (typeof window !== 'undefined') {
      window.removeEventListener('pointermove', onPointerMove, { capture: true })
    }
    hideScrubPreview()
    detachSource()
    bindVideo(null)
    bindHost(null)
    unobserveHostSize()
  })

  return {
    scrubActive,
    previewLoading,
    previewRatio,
    previewLeftPx,
    previewVideoRef,
    formattedPreviewTime,
    formattedPreviewDecodedTime,
    formattedMainCurrentTime,
    formattedMainSeekedTime,
    hasMainSeekResult,
    mainPlayheadRatio,
    previewBottomPx,
    previewWidthPx: SCRUB_PREVIEW_WIDTH_PX,
    previewHeightPx: SCRUB_PREVIEW_HEIGHT_PX,
    trackLeftInsetPx,
    trackRightInsetPx,
    handleScrubPointerMove: onPointerMove,
    seekMainVideoToPointer,
  }
}

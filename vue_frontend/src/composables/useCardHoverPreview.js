import { computed, nextTick, onBeforeUnmount, ref, unref, watch } from 'vue'
import { downloadApi } from '../api/index.js'
import {
  CARD_PREVIEW_MAX_CONCURRENT,
  registerPreviewEvictionHandler,
  releasePreviewSlot,
  unregisterPreviewEvictionHandler,
  waitForPreviewSlot,
} from '../lib/card-hover-preview-session.js'
import {
  attachPreviewSource,
  buildPreviewSegmentStarts,
  detachPreviewSource,
  nextPreviewSegmentIndex,
  pausePreviewPlayback,
  resumePreviewPlayback,
} from '../lib/media-preview-player.js'
import { isMobilePreviewDisabled } from '../lib/preview-device.js'

export const HOVER_PREVIEW_DELAY_MS = 550
export const HOVER_PREVIEW_SEGMENT_SECONDS = 3
export const HOVER_PREVIEW_RATIOS = [0.08, 0.2, 0.32, 0.44, 0.56, 0.68, 0.8, 0.92]

/**
 * 卡片封面 hover 靜音短預覽（桌面）：停留後開始播放，滑鼠移開仍繼續。
 * 預設在卡片離開視窗或片段播完時停止。repeat 為真時片段循環，直到元件卸載。
 * pauseOffscreen 為真時，已開始的預覽離開視角會暫停並凍結片段計時，回到視角再從原處繼續。
 * 同時播放路數預設 6，可由 maxConcurrent 提高；滿載時依 FIFO 取代最早的一路。
 */
export function useCardHoverPreview({
  avid,
  enabled,
  rootRef,
  videoRef,
  resolveStreamUrl,
  repeat = false,
  pauseOffscreen = false,
  maxConcurrent = CARD_PREVIEW_MAX_CONCURRENT,
}) {
  const previewVisible = ref(false)
  const isHovering = ref(false)
  const inView = ref(true)
  let hoverTimer = null
  let segmentTimer = null
  let cancelMetadataWait = null
  let slotHeld = false
  let intersectionObserver = null
  let startGeneration = 0
  let segmentDeadline = 0
  let segmentRemainingMs = 0
  let pendingSegment = null
  let offscreenHeld = false
  /** @type {Array<() => void>} */
  let viewWaiters = []

  const previewId = computed(() => String(unref(avid) || '').trim().toUpperCase())

  const canUsePreview = computed(() => {
    if (isMobilePreviewDisabled()) return false
    return Boolean(unref(enabled))
  })

  function clearHoverTimer() {
    if (hoverTimer) {
      clearTimeout(hoverTimer)
      hoverTimer = null
    }
  }

  function clearSegmentTimer() {
    if (segmentTimer) {
      clearTimeout(segmentTimer)
      segmentTimer = null
    }
  }

  function releaseSlot() {
    if (!slotHeld) return
    releasePreviewSlot(previewId.value)
    slotHeld = false
  }

  function shouldRepeat() {
    return Boolean(unref(repeat))
  }

  function shouldPauseOffscreen() {
    return Boolean(unref(pauseOffscreen))
  }

  function shouldContinuePlayback(generation) {
    if (generation !== startGeneration || !canUsePreview.value) return false
    if (shouldRepeat() && !shouldPauseOffscreen()) return true
    return inView.value
  }

  function flushViewWaiters() {
    const waiters = viewWaiters
    viewWaiters = []
    for (const waiter of waiters) waiter()
  }

  function suspendOffscreenPlayback() {
    if (!shouldPauseOffscreen() || inView.value || !previewVisible.value) return
    if (!offscreenHeld) {
      offscreenHeld = true
      if (segmentTimer && pendingSegment) {
        segmentRemainingMs = Math.max(0, segmentDeadline - Date.now())
        clearSegmentTimer()
      } else {
        segmentRemainingMs = 0
      }
    }
    pausePreviewPlayback(videoRef.value)
  }

  function resumeOffscreenPlayback() {
    if (!inView.value) return
    const held = offscreenHeld
    offscreenHeld = false
    const pending = pendingSegment
    const remaining = segmentRemainingMs
    if (held && pending && pending.generation === startGeneration && previewVisible.value) {
      segmentRemainingMs = 0
      const video = videoRef.value
      if (video) void resumePreviewPlayback(video).catch(() => {})
      armSegmentTimer(
        pending.video,
        pending.starts,
        pending.generation,
        pending.nextIndex,
        remaining
      )
    }
    flushViewWaiters()
  }

  function waitUntilVisible(generation) {
    if (generation !== startGeneration || !canUsePreview.value) return Promise.resolve(false)
    if (!shouldPauseOffscreen()) return Promise.resolve(shouldContinuePlayback(generation))
    if (inView.value) return Promise.resolve(true)
    if (!previewVisible.value) return Promise.resolve(false)
    suspendOffscreenPlayback()
    return new Promise((resolve) => {
      viewWaiters.push(() => {
        resolve(generation === startGeneration && canUsePreview.value && inView.value)
      })
    })
  }

  async function holdIfOffscreen(generation) {
    const visible = await waitUntilVisible(generation)
    if (!visible && generation === startGeneration) stopPreview()
    return visible
  }

  async function playOrHold(video, generation) {
    while (generation === startGeneration && canUsePreview.value) {
      if (!(await waitUntilVisible(generation))) return false
      try {
        await resumePreviewPlayback(video)
        if (shouldPauseOffscreen() && !inView.value) continue
        return generation === startGeneration
      } catch {
        if (shouldPauseOffscreen() && !inView.value && generation === startGeneration) continue
        return false
      }
    }
    return false
  }

  function stopPreview() {
    isHovering.value = false
    clearHoverTimer()
    clearSegmentTimer()
    pendingSegment = null
    segmentRemainingMs = 0
    offscreenHeld = false
    cancelMetadataWait?.()
    cancelMetadataWait = null
    startGeneration += 1
    const video = videoRef.value
    if (video) detachPreviewSource(video)
    previewVisible.value = false
    releaseSlot()
    flushViewWaiters()
  }

  function armSegmentTimer(video, starts, generation, nextIndex, delayMs) {
    clearSegmentTimer()
    const delay = Math.max(0, Number(delayMs) || 0)
    segmentDeadline = Date.now() + delay
    pendingSegment = { video, starts, generation, nextIndex }
    segmentTimer = setTimeout(() => {
      segmentTimer = null
      const job = pendingSegment
      pendingSegment = null
      segmentRemainingMs = 0
      if (!job || job.generation !== startGeneration) return
      void playPreviewSegments(job.video, job.starts, job.generation, job.nextIndex)
    }, delay)
  }

  function resolveUrl() {
    if (typeof resolveStreamUrl === 'function') {
      const custom = resolveStreamUrl()
      if (custom) return custom
    }
    const id = previewId.value
    return id ? downloadApi.getStreamUrl(id) : ''
  }

  function waitForMetadata(video) {
    if (Number.isFinite(video.duration) && video.duration > 0) {
      return Promise.resolve(true)
    }

    return new Promise((resolve) => {
      let settled = false
      const finish = (ready) => {
        if (settled) return
        settled = true
        clearTimeout(timeout)
        video.removeEventListener('loadedmetadata', onLoaded)
        video.removeEventListener('error', onError)
        cancelMetadataWait = null
        resolve(ready)
      }
      const onLoaded = () => finish(true)
      const onError = () => finish(false)
      const timeout = setTimeout(() => finish(false), 8000)
      cancelMetadataWait = () => finish(false)
      video.addEventListener('loadedmetadata', onLoaded, { once: true })
      video.addEventListener('error', onError, { once: true })
    })
  }

  async function playPreviewSegments(video, starts, generation, index = 0) {
    if (!(await holdIfOffscreen(generation))) return
    const segmentIndex = nextPreviewSegmentIndex(index, starts.length, shouldRepeat())
    if (segmentIndex < 0) {
      stopPreview()
      return
    }

    video.currentTime = starts[segmentIndex]
    if (!(await playOrHold(video, generation))) {
      if (generation === startGeneration) stopPreview()
      return
    }

    armSegmentTimer(
      video,
      starts,
      generation,
      index + 1,
      HOVER_PREVIEW_SEGMENT_SECONDS * 1000
    )
  }

  async function startPreview() {
    if (!canUsePreview.value || !inView.value) return
    if (previewVisible.value) return

    const generation = ++startGeneration
    const acquired = await waitForPreviewSlot(previewId.value, {
      maxConcurrent: Number(unref(maxConcurrent)) || CARD_PREVIEW_MAX_CONCURRENT,
    })
    if (!acquired || generation !== startGeneration || !canUsePreview.value) {
      if (acquired) releasePreviewSlot(previewId.value)
      return
    }
    slotHeld = true
    if (!inView.value && !shouldPauseOffscreen()) {
      stopPreview()
      return
    }
    previewVisible.value = true
    await nextTick()
    if (!(await holdIfOffscreen(generation))) return

    const video = videoRef.value
    if (!video) {
      stopPreview()
      return
    }

    try {
      await attachPreviewSource(video, resolveUrl())
      if (!(await holdIfOffscreen(generation))) return
      video.muted = true
      video.playsInline = true
      video.loop = false

      const metadataReady = await waitForMetadata(video)
      if (!metadataReady || !(await holdIfOffscreen(generation))) {
        if (generation === startGeneration) stopPreview()
        return
      }

      const starts = buildPreviewSegmentStarts(
        video.duration,
        HOVER_PREVIEW_RATIOS,
        HOVER_PREVIEW_SEGMENT_SECONDS
      )
      if (!starts.length) {
        stopPreview()
        return
      }
      await playPreviewSegments(video, starts, generation)
    } catch {
      stopPreview()
    }
  }

  function onPointerEnter() {
    if (!canUsePreview.value) return
    isHovering.value = true
    if (previewVisible.value) return
    clearHoverTimer()
    hoverTimer = setTimeout(() => {
      hoverTimer = null
      void startPreview()
    }, HOVER_PREVIEW_DELAY_MS)
  }

  /** 移開滑鼠不停止已開始的預覽，只取消尚未觸發的 hover 計時 */
  function onPointerLeave() {
    isHovering.value = false
    clearHoverTimer()
  }

  function ensureIntersectionObserver() {
    if (intersectionObserver || typeof IntersectionObserver === 'undefined') return
    intersectionObserver = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          inView.value = entry.isIntersecting
          if (entry.isIntersecting) resumeOffscreenPlayback()
          else if (shouldPauseOffscreen()) suspendOffscreenPlayback()
          else if (!shouldRepeat()) stopPreview()
        }
      },
      { root: null, rootMargin: '0px', threshold: 0.05 }
    )
  }

  watch(
    () => rootRef.value,
    (el, prev) => {
      ensureIntersectionObserver()
      if (prev && intersectionObserver) intersectionObserver.unobserve(prev)
      if (el && intersectionObserver) {
        intersectionObserver.observe(el)
        inView.value = true
      }
    },
    { flush: 'post' }
  )

  watch(canUsePreview, (ok) => {
    if (!ok) stopPreview()
  })

  watch(
    previewId,
    (id, prev) => {
      if (prev) unregisterPreviewEvictionHandler(prev)
      if (id) registerPreviewEvictionHandler(id, () => stopPreview())
    },
    { immediate: true }
  )

  onBeforeUnmount(() => {
    unregisterPreviewEvictionHandler(previewId.value)
    stopPreview()
    if (intersectionObserver && rootRef.value) {
      intersectionObserver.unobserve(rootRef.value)
    }
    intersectionObserver?.disconnect()
    intersectionObserver = null
  })

  return {
    previewVisible,
    canUsePreview,
    onPointerEnter,
    onPointerLeave,
  }
}

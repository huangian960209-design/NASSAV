<script setup>
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue'
import { resolveScrubDuration, scrubTrackInsetsForWidth } from '../lib/progress-scrub-preview.js'
import {
  FRAME_SECONDS,
  layoutRangeHandles,
  layoutRangeHitTargets,
  snapToFrame,
} from '../lib/range-selector-layout.js'
import {
  formatRangeClock,
  getTimelineRangeColorStyles,
  resolvePendingRangeDraft,
  timestampPercent,
} from '../lib/timestamps.js'

/** 略短於 Chromium 內建 controls  idle，避免三角比灰條晚消失 */
const CONTROLS_IDLE_MS = 1180
const IDLE_POLL_MS = 50
const LEAVE_HIDE_MS = 160
const POINTER_THROTTLE_MS = 100

const props = defineProps({
  markers: {
    type: Array,
    default: () => [],
  },
  duration: {
    type: Number,
    default: 0,
  },
  currentTime: {
    type: Number,
    default: 0,
  },
  /** 模板傳入 ref 時會自動解包成 HTMLVideoElement */
  videoRef: {
    type: [Object, null],
    default: null,
  },
  /** 播放器外層 relative 容器，用於 pointerleave */
  hostRef: {
    type: [Object, null],
    default: null,
  },
  /** 區段起點已記、待按終點：{ startSeconds, colorIndex? } */
  pendingRange: {
    type: [Object, null],
    default: null,
  },
  /** 編輯區段等情境：固定顯示疊加軌道（不受 controls 自動隱藏） */
  pinVisible: {
    type: Boolean,
    default: false,
  },
  /** 播放中滑鼠離開播放器後隱藏標記；暫停時仍保持顯示 */
  hideOnPointerLeave: {
    type: Boolean,
    default: false,
  },
  /** 疊加軌道距離播放器底緣（px），劇院模式需略高以免遮住原生進度條 */
  markerBarBottom: {
    type: Number,
    default: 22,
  },
  /** 可拖曳起訖並寫回備註或預設區段。唯讀播放只保留點擊跳轉。 */
  rangeAdjustable: {
    type: Boolean,
    default: false,
  },
})

const emit = defineEmits(['seek', 'adjust-range', 'adjust-pending-start'])

const barRef = ref(null)
const trackWidthPx = ref(0)
const dragState = ref(null)
const hoveredKey = ref(null)
const selectedKey = ref(null)
const openClusterId = ref(null)
let hoverCloseTimer = null
let clusterCloseTimer = null
let suppressClick = false
const liveMediaDuration = ref(0)
const defaultInsets = scrubTrackInsetsForWidth(0)
const trackInsetLeftPx = ref(defaultInsets.left)
const trackInsetRightPx = ref(defaultInsets.right)
let barResizeObserver = null

/** 倒三角對齊原生進度條，必須用媒體元素的實際片長，不能用資料庫片長。 */
const layoutDuration = computed(() =>
  resolveScrubDuration(liveMediaDuration.value, props.duration)
)

function syncLiveMediaDuration() {
  const live = Number(boundVideo?.duration)
  liveMediaDuration.value = Number.isFinite(live) && live > 0 ? live : 0
}

function syncTrackInsets() {
  const width = barRef.value?.getBoundingClientRect().width || 0
  const insets = scrubTrackInsetsForWidth(width)
  trackInsetLeftPx.value = insets.left
  trackInsetRightPx.value = insets.right
  trackWidthPx.value = Math.max(0, width - insets.left - insets.right)
}

function observeBarSize() {
  barResizeObserver?.disconnect()
  barResizeObserver = null
  const bar = barRef.value
  if (!bar || typeof ResizeObserver === 'undefined') return
  syncTrackInsets()
  barResizeObserver = new ResizeObserver(() => {
    syncTrackInsets()
  })
  barResizeObserver.observe(bar)
}

const controlsVisible = ref(false)
const hostHovered = ref(false)
const videoPaused = ref(true)
let lastActivityAt = 0
let pointerThrottleUntil = 0
let idlePollTimer = null
let boundVideo = null
let boundHost = null

const visiblePointMarkers = computed(() => {
  const dur = layoutDuration.value
  if (dur <= 0) return []
  return props.markers.filter(
    (item) =>
      item.kind === 'point' &&
      Number.isFinite(item.seconds) &&
      item.seconds >= 0 &&
      item.seconds <= dur
  )
})

const visibleRangeMarkers = computed(() => {
  const dur = layoutDuration.value
  if (dur <= 0) return []
  return props.markers
    .filter((item) => item.kind === 'range')
    .map((item) => {
      const start = Math.max(0, Math.min(item.startSeconds, item.endSeconds))
      const end = Math.min(dur, Math.max(item.startSeconds, item.endSeconds))
      return { ...item, startSeconds: start, endSeconds: end }
    })
    .filter((item) => item.endSeconds > item.startSeconds)
})

const pendingRangeMarker = computed(() => {
  if (!props.pendingRange) return null
  return resolvePendingRangeDraft(
    props.pendingRange.startSeconds,
    props.currentTime,
    layoutDuration.value,
    props.pendingRange.colorIndex ?? 0
  )
})

const laidOutRanges = computed(() => {
  const dur = layoutDuration.value
  const drag = dragState.value
  const width = trackWidthPx.value
  const items = visibleRangeMarkers.value.map((marker, index) => {
    const key = Number.isInteger(marker.segmentIndex) ? `seg:${marker.segmentIndex}` : `idx:${index}`
    const live =
      drag?.key === key
        ? { ...marker, startSeconds: drag.startSeconds, endSeconds: drag.endSeconds }
        : marker
    return {
      ...live,
      key,
      layout: layoutRangeHandles({
        startSeconds: live.startSeconds,
        endSeconds: live.endSeconds,
        duration: dur,
        trackWidthPx: width,
      }),
    }
  })
  const hits = layoutRangeHitTargets(items, dur, width)
  const hitByKey = new Map(hits.map((hit) => [hit.key, hit]))
  return items.map((item) => ({
    ...item,
    hit: hitByKey.get(item.key) || {
      left: 0,
      width: 40,
      row: 0,
      lifted: false,
      expandable: false,
      clusterId: null,
    },
  }))
})

const clusterZones = computed(() => {
  const groups = new Map()
  for (const marker of laidOutRanges.value) {
    const hit = marker.hit
    if (!hit?.expandable || !hit.clusterId) continue
    const group = groups.get(hit.clusterId) || {
      id: hit.clusterId,
      left: hit.mid,
      right: hit.mid,
    }
    group.left = Math.min(group.left, hit.mid)
    group.right = Math.max(group.right, hit.mid)
    groups.set(hit.clusterId, group)
  }
  const width = trackWidthPx.value || 0
  return [...groups.values()].map((group) => {
    const pad = 28
    const minWidth = 56
    let left = group.left - pad
    let zoneWidth = group.right - group.left + pad * 2
    if (zoneWidth < minWidth) {
      left -= (minWidth - zoneWidth) / 2
      zoneWidth = minWidth
    }
    if (width > 0) {
      left = Math.min(Math.max(left, 0), Math.max(0, width - Math.min(zoneWidth, width)))
      zoneWidth = Math.min(zoneWidth, width - left)
    }
    return { id: group.id, left, width: Math.max(zoneWidth, 0) }
  })
})

const revealedKey = computed(() => {
  const drag = dragState.value
  if (drag?.key && drag.key !== 'pending') return drag.key
  if (hoveredKey.value) return hoveredKey.value
  return selectedKey.value
})

const revealedMarker = computed(
  () => laidOutRanges.value.find((item) => item.key === revealedKey.value) || null
)

const pendingDisplay = computed(() => {
  const base = pendingRangeMarker.value
  if (!base) return null
  if (dragState.value?.key !== 'pending') return base
  const start = dragState.value.startSeconds
  return { ...base, startSeconds: start, endSeconds: Math.max(start, base.endSeconds) }
})

const showPendingRangeBand = computed(
  () => pendingDisplay.value != null && pendingDisplay.value.endSeconds > pendingDisplay.value.startSeconds
)

const showBar = computed(() => {
  if (layoutDuration.value <= 0) return false
  if (dragState.value || hoveredKey.value || selectedKey.value) return true
  if (props.hideOnPointerLeave && !hostHovered.value && !videoPaused.value) return false
  if (props.pinVisible) return true
  const hasContent =
    visiblePointMarkers.value.length > 0 ||
    visibleRangeMarkers.value.length > 0 ||
    pendingRangeMarker.value != null
  if (!hasContent) return false
  if (pendingRangeMarker.value) return true
  return controlsVisible.value
})

const playheadPercent = computed(() =>
  timestampPercent(props.currentTime, layoutDuration.value)
)

/** 固定顯示標記時，僅在原生控制列已隱藏才畫備用進度軌，避免與原生 scrubber 重疊 */
const showPinnedProgressTrack = computed(
  () => props.pinVisible && !controlsVisible.value
)

function resolveElement(source) {
  if (!source) return null
  if (source instanceof HTMLElement) return source
  if (typeof source === 'object' && 'value' in source) {
    const inner = source.value
    return inner instanceof HTMLElement ? inner : null
  }
  return null
}

function resolveVideoElement() {
  return resolveElement(props.videoRef)
}

function resolveHostElement() {
  return resolveElement(props.hostRef)
}

function markerStyle(seconds) {
  return { left: `${timestampPercent(seconds, layoutDuration.value)}%` }
}

function rangeBarStyle(marker) {
  const left = timestampPercent(marker.startSeconds, layoutDuration.value)
  const right = timestampPercent(marker.endSeconds, layoutDuration.value)
  return {
    left: `${left}%`,
    width: `${Math.max(right - left, 0.35)}%`,
    ...getTimelineRangeColorStyles(marker.colorIndex ?? 0),
  }
}

function rangeHitStyle(marker) {
  const hit = marker.hit || { left: 0, width: 40, row: 0 }
  return {
    left: `${hit.left}px`,
    width: `${hit.width}px`,
    '--hit-row': hit.row || 0,
    ...getTimelineRangeColorStyles(marker.colorIndex ?? 0),
  }
}

function rangeSliverStyle(marker) {
  const start = timestampPercent(marker.startSeconds, layoutDuration.value)
  const end = timestampPercent(marker.endSeconds, layoutDuration.value)
  return {
    left: `${(start + end) / 2}%`,
    ...getTimelineRangeColorStyles(marker.colorIndex ?? 0),
  }
}

function clusterIdOf(key) {
  if (!key) return null
  return laidOutRanges.value.find((item) => item.key === key)?.hit?.clusterId || null
}

function isClusterOpen(clusterId) {
  if (!clusterId) return false
  if (openClusterId.value === clusterId) return true
  return clusterIdOf(dragState.value?.key) === clusterId
}

function showRangeHit(marker) {
  if (!marker.hit?.expandable) return true
  return isClusterOpen(marker.hit.clusterId)
}

function staysInCluster(clusterId, event) {
  const next = event?.relatedTarget
  if (!(next instanceof Element) || !clusterId) return false
  const escaped = typeof CSS !== 'undefined' && CSS.escape ? CSS.escape(clusterId) : clusterId
  return Boolean(next.closest(`[data-cluster="${escaped}"]`))
}

function onClusterEnter(clusterId) {
  if (!clusterId) return
  if (clusterCloseTimer) {
    clearTimeout(clusterCloseTimer)
    clusterCloseTimer = null
  }
  openClusterId.value = clusterId
}

function onClusterLeave(clusterId, event) {
  if (!clusterId || staysInCluster(clusterId, event)) return
  if (clusterCloseTimer) clearTimeout(clusterCloseTimer)
  clusterCloseTimer = setTimeout(() => {
    if (openClusterId.value === clusterId && clusterIdOf(dragState.value?.key) !== clusterId) {
      openClusterId.value = null
    }
  }, 420)
}

function rangePinBackground(marker, which) {
  const styles = getTimelineRangeColorStyles(marker.colorIndex ?? 0)
  const key = which === 'end' ? '--range-pin-end' : '--range-pin-start'
  return { background: styles[key] }
}

function chipFill(marker, edge) {
  const styles = getTimelineRangeColorStyles(marker.colorIndex ?? 0)
  const fill = edge === 'end' ? styles['--range-pin-end'] : styles['--range-pin-start']
  return { '--callout-fill': fill }
}

function editorStyle(marker) {
  const width = trackWidthPx.value || 0
  const hit = marker.hit || { left: 0, width: 40, row: 0 }
  const center = hit.left + hit.width / 2
  const panelWidth = 196
  const left =
    width > 0
      ? Math.min(Math.max(center, panelWidth / 2), Math.max(panelWidth / 2, width - panelWidth / 2))
      : 0
  return {
    left: `${left}px`,
    '--editor-lift': `${(hit.expandable ? 36 : 22) + (hit.row || 0) * (hit.expandable ? 32 : 40)}px`,
  }
}

function isActiveEdge(marker, edge) {
  return dragState.value?.key === marker.key && dragState.value.edge === edge
}

function isInertEdge(marker, edge) {
  const drag = dragState.value
  if (!drag) return false
  return drag.key !== marker.key || drag.edge !== edge
}

function onRangePointerEnter(key) {
  if (hoverCloseTimer) {
    clearTimeout(hoverCloseTimer)
    hoverCloseTimer = null
  }
  hoveredKey.value = key
  onClusterEnter(clusterIdOf(key))
}

function onRangePointerLeave(key, event) {
  if (hoverCloseTimer) clearTimeout(hoverCloseTimer)
  hoverCloseTimer = setTimeout(() => {
    if (hoveredKey.value === key && dragState.value?.key !== key) hoveredKey.value = null
  }, 420)
  onClusterLeave(clusterIdOf(key), event)
}

function detachDragListeners() {
  window.removeEventListener('pointermove', onWindowPointerMove)
  window.removeEventListener('pointerup', onWindowPointerUp)
  window.removeEventListener('pointercancel', onWindowPointerUp)
}

function applyDragSeconds(seconds) {
  const drag = dragState.value
  if (!drag) return
  const dur = layoutDuration.value
  const step = drag.ultraShort ? FRAME_SECONDS : 0.1
  const next = Math.min(dur, Math.max(0, snapToFrame(seconds, step)))
  if (drag.key === 'pending') {
    const cap = Math.max(0, Math.min(dur, props.currentTime) - FRAME_SECONDS)
    drag.startSeconds = Math.min(next, cap)
    return
  }
  if (drag.edge === 'start') {
    drag.startSeconds = Math.min(next, Math.max(0, drag.endSeconds - FRAME_SECONDS))
  } else {
    drag.endSeconds = Math.max(next, Math.min(dur, drag.startSeconds + FRAME_SECONDS))
  }
}

function onWindowPointerMove(event) {
  const drag = dragState.value
  if (!drag || event.pointerId !== drag.pointerId) return
  if (Math.hypot(event.clientX - drag.originX, event.clientY - drag.originY) >= 4) {
    drag.moved = true
  }
  if (!drag.moved) return
  markUserActivity()
  const surface = barRef.value?.querySelector('.timestamp-marker-track')
  if (!surface) return
  const rect = surface.getBoundingClientRect()
  const span = drag.windowEnd - drag.windowStart
  const pxPerSecond = rect.width > 0 && span > 0 ? rect.width / span : 0
  if (pxPerSecond <= 0) return
  applyDragSeconds(drag.originSeconds + (event.clientX - drag.originX) / pxPerSecond)
}

function onWindowPointerUp(event) {
  const drag = dragState.value
  if (!drag || (event && event.pointerId !== drag.pointerId)) return
  detachDragListeners()
  dragState.value = null
  suppressClick = true
  window.setTimeout(() => {
    suppressClick = false
  }, 0)
  if (!drag.moved) {
    emit('seek', drag.edge === 'end' ? drag.endSeconds : drag.startSeconds)
    return
  }
  if (drag.key === 'pending') {
    emit('adjust-pending-start', drag.startSeconds)
    return
  }
  emit('adjust-range', {
    raw: drag.raw || '',
    segmentIndex: drag.segmentIndex,
    startSeconds: drag.startSeconds,
    endSeconds: drag.endSeconds,
  })
}

function onHandlePointerDown(event, marker, edge) {
  if (!props.rangeAdjustable) return
  if (event.button != null && event.button !== 0) return
  event.preventDefault()
  event.stopPropagation()
  if (marker.key !== 'pending') selectedKey.value = marker.key
  const dur = layoutDuration.value
  suppressClick = true
  onRangePointerEnter(marker.key)
  dragState.value = {
    key: marker.key,
    edge,
    surface: 'main',
    raw: marker.raw || '',
    segmentIndex: marker.segmentIndex,
    startSeconds: marker.startSeconds,
    endSeconds: marker.endSeconds,
    originSeconds: edge === 'end' ? marker.endSeconds : marker.startSeconds,
    originX: event.clientX,
    originY: event.clientY,
    moved: false,
    pointerId: event.pointerId,
    ultraShort: Boolean(marker.layout?.ultraShort),
    windowStart: 0,
    windowEnd: dur,
  }
  window.addEventListener('pointermove', onWindowPointerMove)
  window.addEventListener('pointerup', onWindowPointerUp)
  window.addEventListener('pointercancel', onWindowPointerUp)
}

function onPendingPointerDown(event) {
  const marker = pendingDisplay.value
  if (!marker) return
  onHandlePointerDown(
    event,
    {
      key: 'pending',
      raw: '',
      startSeconds: marker.startSeconds,
      endSeconds: marker.endSeconds,
      layout: { ultraShort: false },
    },
    'start',
    'main'
  )
}

function onHandleClick(event, seconds) {
  event.stopPropagation()
  if (suppressClick) {
    suppressClick = false
    return
  }
  emit('seek', seconds)
}

function onRangeBandClick(event, marker) {
  event.stopPropagation()
  if (!props.rangeAdjustable) {
    emit('seek', marker.startSeconds)
    return
  }
  if (selectedKey.value !== marker.key) {
    selectedKey.value = marker.key
    return
  }
  emit('seek', marker.startSeconds)
}

function onEditorChipClick(event, marker) {
  event.stopPropagation()
  if (suppressClick) {
    suppressClick = false
    return
  }
  if (!props.rangeAdjustable) {
    emit('seek', marker.startSeconds)
    return
  }
  selectedKey.value = marker.key
}

function handleSeek(seconds) {
  emit('seek', seconds)
}

function handleTrackClick(event) {
  selectedKey.value = null
  const dur = layoutDuration.value
  if (dur <= 0) return
  const rect = event.currentTarget.getBoundingClientRect()
  const ratio = Math.min(1, Math.max(0, (event.clientX - rect.left) / rect.width))
  emit('seek', ratio * dur)
}

function stopIdlePoll() {
  if (idlePollTimer) {
    clearInterval(idlePollTimer)
    idlePollTimer = null
  }
}

function syncControlsVisibilityFromIdle() {
  const video = boundVideo
  if (!video) {
    controlsVisible.value = false
    return
  }
  if (video.paused) {
    controlsVisible.value = true
    return
  }
  controlsVisible.value = Date.now() - lastActivityAt < CONTROLS_IDLE_MS
}

function startIdlePoll() {
  if (idlePollTimer) return
  idlePollTimer = setInterval(syncControlsVisibilityFromIdle, IDLE_POLL_MS)
}

function markUserActivity() {
  if (!boundVideo) return
  lastActivityAt = Date.now()
  controlsVisible.value = true
  startIdlePoll()
}

function onThrottledPointerActivity() {
  const now = Date.now()
  if (now < pointerThrottleUntil) return
  pointerThrottleUntil = now + POINTER_THROTTLE_MS
  markUserActivity()
}

function onHostPointerLeave() {
  hostHovered.value = false
  if (props.pinVisible && !props.hideOnPointerLeave) return
  if (boundVideo && !boundVideo.paused) {
    lastActivityAt = Date.now() - CONTROLS_IDLE_MS + LEAVE_HIDE_MS
    syncControlsVisibilityFromIdle()
  }
}

function onHostPointerEnter() {
  hostHovered.value = true
  markUserActivity()
}

function onVideoPause() {
  videoPaused.value = true
  controlsVisible.value = true
}

function onVideoPlay() {
  videoPaused.value = false
  markUserActivity()
}

function unbindVideo(video) {
  if (!video) return
  video.removeEventListener('pointermove', onThrottledPointerActivity)
  video.removeEventListener('touchstart', markUserActivity)
  video.removeEventListener('pointerdown', markUserActivity)
  video.removeEventListener('click', markUserActivity)
  video.removeEventListener('seeking', markUserActivity)
  video.removeEventListener('seeked', markUserActivity)
  video.removeEventListener('volumechange', markUserActivity)
  video.removeEventListener('pause', onVideoPause)
  video.removeEventListener('play', onVideoPlay)
  video.removeEventListener('loadedmetadata', syncLiveMediaDuration)
  video.removeEventListener('durationchange', syncLiveMediaDuration)
}

function bindVideo(video) {
  unbindVideo(boundVideo)
  boundVideo = video
  if (!video) {
    videoPaused.value = true
    controlsVisible.value = false
    liveMediaDuration.value = 0
    return
  }
  video.addEventListener('pointermove', onThrottledPointerActivity)
  video.addEventListener('touchstart', markUserActivity, { passive: true })
  video.addEventListener('pointerdown', markUserActivity)
  video.addEventListener('click', markUserActivity)
  video.addEventListener('seeking', markUserActivity)
  video.addEventListener('seeked', markUserActivity)
  video.addEventListener('volumechange', markUserActivity)
  video.addEventListener('pause', onVideoPause)
  video.addEventListener('play', onVideoPlay)
  video.addEventListener('loadedmetadata', syncLiveMediaDuration)
  video.addEventListener('durationchange', syncLiveMediaDuration)
  syncLiveMediaDuration()
  if (video.paused) onVideoPause()
  else onVideoPlay()
}

function unbindHost(host) {
  if (!host) return
  host.removeEventListener('pointerleave', onHostPointerLeave)
  host.removeEventListener('pointerenter', onHostPointerEnter)
}

function bindHost(host) {
  unbindHost(boundHost)
  boundHost = host
  hostHovered.value = Boolean(host?.matches?.(':hover'))
  if (!host) return
  host.addEventListener('pointerleave', onHostPointerLeave)
  host.addEventListener('pointerenter', onHostPointerEnter)
}

function syncBindings() {
  bindVideo(resolveVideoElement())
  bindHost(resolveHostElement())
}

watch(
  () => [resolveVideoElement(), resolveHostElement()],
  () => syncBindings(),
  { immediate: true, flush: 'post' }
)

watch(laidOutRanges, (items) => {
  if (selectedKey.value && !items.some((item) => item.key === selectedKey.value)) {
    selectedKey.value = null
  }
})

watch(
  () => props.pendingRange,
  (value) => {
    if (value) controlsVisible.value = true
  },
  { deep: true }
)

watch(
  () => props.pinVisible,
  (value) => {
    if (value) {
      controlsVisible.value = true
      markUserActivity()
    }
  },
  { immediate: true }
)

watch(
  showBar,
  async (visible) => {
    if (!visible) {
      barResizeObserver?.disconnect()
      barResizeObserver = null
      return
    }
    await nextTick()
    observeBarSize()
  },
  { flush: 'post', immediate: true }
)

onBeforeUnmount(() => {
  if (hoverCloseTimer) clearTimeout(hoverCloseTimer)
  if (clusterCloseTimer) clearTimeout(clusterCloseTimer)
  detachDragListeners()
  dragState.value = null
  stopIdlePoll()
  unbindVideo(boundVideo)
  unbindHost(boundHost)
  boundVideo = null
  boundHost = null
  barResizeObserver?.disconnect()
  barResizeObserver = null
})
</script>

<template>
  <div
    v-if="showBar"
    ref="barRef"
    class="timestamp-marker-bar pointer-events-none absolute inset-x-0 z-20"
    :style="{
      '--marker-bar-bottom': `${Math.max(0, markerBarBottom)}px`,
      '--marker-bar-inset-left': `${trackInsetLeftPx}px`,
      '--marker-bar-inset-right': `${trackInsetRightPx}px`,
    }"
    aria-hidden="false"
  >
    <div
      class="timestamp-marker-track relative pointer-events-auto"
      :class="{ 'timestamp-marker-track--pinned': showPinnedProgressTrack }"
      role="slider"
      :aria-valuemin="0"
      :aria-valuemax="duration"
      :aria-valuenow="currentTime"
      aria-label="備註時間點（疊加於播放進度條）"
      @click="handleTrackClick"
      @pointermove="onThrottledPointerActivity"
    >
      <span
        v-if="showPinnedProgressTrack"
        class="timestamp-marker-playhead pointer-events-none absolute top-1/2 z-[2] -translate-x-1/2 -translate-y-1/2"
        :style="{ left: `${playheadPercent}%` }"
        aria-hidden="true"
      />
      <span
        v-for="marker in laidOutRanges"
        v-show="marker.hit?.expandable && !isClusterOpen(marker.hit.clusterId)"
        :key="`${marker.key}-sliver`"
        class="timestamp-marker-range-sliver pointer-events-none"
        :style="rangeSliverStyle(marker)"
        aria-hidden="true"
      />
      <button
        v-for="zone in clusterZones"
        :key="zone.id"
        type="button"
        class="timestamp-marker-cluster-zone absolute"
        :data-cluster="zone.id"
        :style="{ left: `${zone.left}px`, width: `${zone.width}px` }"
        aria-label="展開鄰近區段"
        @pointerenter="onClusterEnter(zone.id)"
        @pointerleave="onClusterLeave(zone.id, $event)"
        @click.stop
      />
      <template v-for="marker in laidOutRanges" :key="marker.key">
        <button
          v-if="showRangeHit(marker)"
          type="button"
          class="timestamp-marker-range-hit absolute"
          :data-cluster="marker.hit?.clusterId || undefined"
          :class="{
            'is-expandable': marker.hit?.expandable,
            'is-lifted': marker.hit?.lifted,
            'is-compact': marker.hit && marker.hit.width <= 40,
            'is-revealed': marker.key === revealedKey,
            'is-selected': marker.key === selectedKey,
          }"
          :style="rangeHitStyle(marker)"
          :title="`區段 ${formatRangeClock(marker.startSeconds)}~${formatRangeClock(marker.endSeconds)}`"
          :aria-label="`選取區段 ${formatRangeClock(marker.startSeconds)} 到 ${formatRangeClock(marker.endSeconds)}`"
          @pointerenter="onRangePointerEnter(marker.key)"
          @pointerleave="onRangePointerLeave(marker.key, $event)"
          @click.stop="onRangeBandClick($event, marker)"
        >
          <span class="timestamp-marker-range-band" aria-hidden="true" />
        </button>
      </template>
      <template v-if="pendingDisplay">
        <button
          v-if="showPendingRangeBand"
          type="button"
          class="timestamp-marker-range-hit timestamp-marker-range-hit--draft absolute z-[0]"
          :style="rangeBarStyle(pendingDisplay)"
          title="區段預覽（迄點跟隨播放位置）"
          aria-label="區段預覽"
          @click.stop="handleSeek(pendingDisplay.startSeconds)"
        >
          <span class="timestamp-marker-range-band timestamp-marker-range-band--draft" aria-hidden="true" />
        </button>
        <button
          type="button"
          class="timestamp-marker-dot timestamp-marker-dot--range timestamp-marker-dot--on-line absolute"
          :class="{ 'is-active': dragState?.key === 'pending' }"
          :style="markerStyle(pendingDisplay.startSeconds)"
          title="區段起點（待完成）"
          :aria-label="`調整區段起點，目前 ${formatRangeClock(pendingDisplay.startSeconds)}`"
          @pointerdown="onPendingPointerDown"
          @click.stop="onHandleClick($event, pendingDisplay.startSeconds)"
        >
          <span class="timestamp-marker-label">起 {{ formatRangeClock(pendingDisplay.startSeconds) }}</span>
          <span
            class="timestamp-marker-pin timestamp-marker-pin--range"
            :style="rangePinBackground(pendingDisplay, 'start')"
          />
        </button>
      </template>
      <button
        v-for="marker in visiblePointMarkers"
        :key="`point-${marker.seconds}-${marker.display}`"
        type="button"
        class="timestamp-marker-dot absolute z-[1]"
        :style="markerStyle(marker.seconds)"
        :title="`跳轉至 ${marker.display}`"
        :aria-label="`跳轉至 ${marker.display}`"
        @click.stop="handleSeek(marker.seconds)"
      >
        <span class="timestamp-marker-label">{{ marker.display }}</span>
        <span class="timestamp-marker-pin" />
      </button>
    </div>
    <div
      v-if="revealedMarker"
      class="timestamp-range-editor"
      :class="{ 'is-selected': revealedMarker.key === selectedKey && rangeAdjustable }"
      :data-cluster="revealedMarker.hit?.clusterId || undefined"
      :style="editorStyle(revealedMarker)"
      @pointerenter="onRangePointerEnter(revealedMarker.key)"
      @pointerleave="onRangePointerLeave(revealedMarker.key, $event)"
      @click.stop
    >
      <button
        type="button"
        class="timestamp-callout timestamp-callout--start"
        :class="{
          'is-active': isActiveEdge(revealedMarker, 'start'),
          'is-inert': isInertEdge(revealedMarker, 'start'),
        }"
        :style="chipFill(revealedMarker, 'start')"
        :aria-label="`調整區段開始，目前 ${formatRangeClock(revealedMarker.startSeconds)}`"
        @pointerdown="onHandlePointerDown($event, revealedMarker, 'start')"
        @click.stop="onEditorChipClick($event, revealedMarker)"
      >
        <span class="timestamp-callout-kicker">IN 開始</span>
        <span class="timestamp-callout-time">{{ formatRangeClock(revealedMarker.startSeconds) }}</span>
      </button>
      <button
        type="button"
        class="timestamp-callout timestamp-callout--end"
        :class="{
          'is-active': isActiveEdge(revealedMarker, 'end'),
          'is-inert': isInertEdge(revealedMarker, 'end'),
        }"
        :style="chipFill(revealedMarker, 'end')"
        :aria-label="`調整區段結束，目前 ${formatRangeClock(revealedMarker.endSeconds)}`"
        @pointerdown="onHandlePointerDown($event, revealedMarker, 'end')"
        @click.stop="onEditorChipClick($event, revealedMarker)"
      >
        <span class="timestamp-callout-kicker">OUT 結束</span>
        <span class="timestamp-callout-time">{{ formatRangeClock(revealedMarker.endSeconds) }}</span>
      </button>
    </div>
  </div>
</template>

<style scoped>
.timestamp-marker-bar {
  --marker-bar-bottom: 22px;
  --marker-bar-inset-left: 21.85px;
  --marker-bar-inset-right: 21.4px;
  bottom: calc(var(--marker-bar-bottom) + env(safe-area-inset-bottom, 0px));
  padding-left: var(--marker-bar-inset-left);
  padding-right: var(--marker-bar-inset-right);
}

.timestamp-marker-track {
  height: 4px;
  cursor: pointer;
}

.timestamp-marker-track--pinned {
  height: 6px;
  border-radius: 9999px;
  background: color-mix(in srgb, var(--text-primary) 22%, transparent);
  box-shadow: 0 0 0 1px color-mix(in srgb, var(--text-primary) 12%, transparent);
}

.timestamp-marker-playhead {
  width: 3px;
  height: 14px;
  border-radius: 9999px;
  background: var(--accent-primary);
  box-shadow: 0 0 6px color-mix(in srgb, var(--accent-primary) 65%, transparent);
}

.timestamp-marker-range-sliver {
  position: absolute;
  top: 50%;
  z-index: 0;
  width: 8px;
  height: 8px;
  margin-top: -4px;
  margin-left: -4px;
  border-radius: 9999px;
  background: var(--range-color);
  box-shadow: 0 0 0 1px var(--range-band-edge);
}

.timestamp-marker-cluster-zone {
  top: 50%;
  z-index: 1;
  height: 48px;
  margin-top: -40px;
  padding: 0;
  border: none;
  background: transparent;
  cursor: pointer;
}

.timestamp-marker-range-hit {
  top: 50%;
  z-index: 2;
  display: flex;
  align-items: center;
  height: 36px;
  margin-top: calc(-18px - var(--hit-row, 0) * 40px);
  padding: 0;
  border: none;
  background: transparent;
  cursor: pointer;
}

.timestamp-marker-range-band {
  display: block;
  width: 100%;
  height: 8px;
  border-radius: 9999px;
  background: var(--range-band);
  box-shadow: 0 0 0 1px var(--range-band-edge);
}

.timestamp-marker-range-hit.is-expandable {
  align-items: flex-end;
  height: 28px;
  margin-top: calc(-28px - var(--hit-row, 0) * 32px);
}

.timestamp-marker-range-hit.is-compact .timestamp-marker-range-band,
.timestamp-marker-range-hit.is-lifted .timestamp-marker-range-band {
  height: 22px;
  border-radius: 0.45rem;
}

.timestamp-marker-range-hit.is-expandable .timestamp-marker-range-band {
  height: 22px;
  border-radius: 0.45rem 0.45rem 0.15rem 0.15rem;
}

.timestamp-marker-range-hit.is-revealed .timestamp-marker-range-band,
.timestamp-marker-range-hit.is-selected .timestamp-marker-range-band {
  background: var(--range-color);
}

.timestamp-marker-range-hit.is-revealed:not(.is-compact):not(.is-lifted) .timestamp-marker-range-band,
.timestamp-marker-range-hit.is-selected:not(.is-compact):not(.is-lifted) .timestamp-marker-range-band {
  height: 10px;
}

.timestamp-marker-range-band--draft {
  background: var(--range-band);
  box-shadow:
    inset 0 0 0 1px var(--range-band-edge),
    0 0 0 1px color-mix(in srgb, var(--range-color) 55%, transparent);
}

.timestamp-marker-dot--range:hover .timestamp-marker-pin--range,
.timestamp-marker-dot--range:focus-visible .timestamp-marker-pin--range {
  filter: brightness(1.12);
}

.timestamp-marker-dot {
  top: 50%;
  width: 24px;
  height: 16px;
  margin-top: -16px;
  transform: translateX(-50%);
  padding: 0;
  border: none;
  background: transparent;
  cursor: pointer;
}

.timestamp-marker-dot--on-line {
  width: 36px;
  height: 28px;
  margin-top: -28px;
  z-index: 3;
  touch-action: none;
}

.timestamp-marker-dot.is-active,
.timestamp-callout.is-active {
  z-index: 6;
  outline: 2px solid var(--text-inverse);
  outline-offset: 1px;
  border-radius: 0.45rem;
}

.timestamp-marker-dot.is-inert,
.timestamp-callout.is-inert {
  pointer-events: none;
  opacity: 0.4;
}

.timestamp-range-editor {
  position: absolute;
  bottom: calc(100% + var(--editor-lift, 22px));
  z-index: 6;
  display: flex;
  gap: 0.4rem;
  transform: translateX(-50%);
  pointer-events: auto;
}

.timestamp-callout {
  min-width: 4.6rem;
  padding: 0.2rem 0.55rem 0.24rem;
  border: none;
  border-radius: 0.45rem;
  background: color-mix(in srgb, var(--callout-fill) 82%, black);
  color: var(--text-inverse);
  text-align: center;
  cursor: pointer;
  touch-action: none;
  box-shadow: 0 8px 16px color-mix(in srgb, var(--bg-primary) 55%, transparent);
}

.timestamp-range-editor.is-selected .timestamp-callout {
  cursor: grab;
}

.timestamp-callout.is-active {
  cursor: grabbing;
}

.timestamp-callout-kicker {
  display: block;
  font-size: 0.62rem;
  font-weight: 700;
  letter-spacing: 0.04em;
  line-height: 1.15;
}

.timestamp-callout-time {
  display: block;
  margin-top: 0.06rem;
  font-size: 0.78rem;
  font-weight: 600;
  line-height: 1.15;
  font-variant-numeric: tabular-nums;
}

/* 倒三角：尖端在按鈕底邊 = track 垂直中心（對準原生進度條） */
.timestamp-marker-pin {
  display: block;
  width: 100%;
  height: 100%;
  background: var(--accent-secondary);
  clip-path: polygon(50% 100%, 0 0, 100% 0);
  transform-origin: 50% 100%;
  filter: drop-shadow(0 0 1px rgba(0, 0, 0, 0.85)) drop-shadow(0 1px 3px rgba(0, 0, 0, 0.45));
  transition:
    transform 0.15s ease,
    background 0.15s ease;
}

.timestamp-marker-dot:not(.timestamp-marker-dot--range):hover .timestamp-marker-pin,
.timestamp-marker-dot:not(.timestamp-marker-dot--range):focus-visible .timestamp-marker-pin {
  transform: scale(1.12);
  background: var(--accent-primary);
}

.timestamp-marker-dot--range:hover .timestamp-marker-pin--range,
.timestamp-marker-dot--range:focus-visible .timestamp-marker-pin--range {
  transform: scale(1.12);
}

.timestamp-marker-label {
  position: absolute;
  left: 50%;
  bottom: calc(100% + 10px);
  transform: translateX(-50%);
  padding: 0.12rem 0.4rem;
  border-radius: 0.25rem;
  font-size: 0.65rem;
  line-height: 1.2;
  color: var(--text-primary);
  background: var(--bg-secondary);
  border: 1px solid rgba(255, 255, 255, 0.12);
  opacity: 0;
  pointer-events: none;
  white-space: nowrap;
  transition: opacity 0.15s ease;
}

.timestamp-marker-dot:hover .timestamp-marker-label,
.timestamp-marker-dot:focus-visible .timestamp-marker-label,
.timestamp-marker-dot.is-active .timestamp-marker-label {
  opacity: 1;
}

.timestamp-marker-dot--range .timestamp-marker-pin--range {
  position: absolute;
  left: 50%;
  bottom: 0;
  width: 14px;
  height: 12px;
  margin-left: -7px;
}

</style>

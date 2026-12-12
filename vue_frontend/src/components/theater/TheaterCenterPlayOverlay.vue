<script setup>
import { computed, onBeforeUnmount, ref, unref, watch } from 'vue'
import { clampSeekTime, formatVideoTime, getHoldSeekRate } from '../../lib/video-seek.js'

const LONG_PRESS_DELAY_MS = 500
const SEEK_TICK_MS = 100
const SEEK_STEP_SECONDS = 10

const props = defineProps({
  show: {
    type: Boolean,
    default: false,
  },
  paused: {
    type: Boolean,
    default: true,
  },
  label: {
    type: String,
    default: '播放',
  },
  /** 播放器外層 relative 容器，用於 pointer 進出判定（滑鼠離開時隱藏中央播放鈕） */
  hostRef: {
    type: [Object, null],
    default: null,
  },
  /** 播放中點中央區域時觸發（例如四格切換音效） */
  centerActionWhenPlaying: {
    type: Boolean,
    default: false,
  },
  centerActionLabel: {
    type: String,
    default: '切換此格音效',
  },
  /** 預留給日後的 VTT / sprite 預覽圖來源；未提供時只顯示目標時間。 */
  previewImageUrl: {
    type: String,
    default: '',
  },
  /** 手機直向滑動時仍顯示左右快轉，不沿用窄螢幕隱藏規則。 */
  coarseSeek: {
    type: Boolean,
    default: false,
  },
  /** 底部自訂控制列高度，左右快轉區停在這條線以上。 */
  controlsReserve: {
    type: String,
    default: '',
  },
  /** 手機劇院改由底部列播放，不顯示中央大圓鈕。 */
  hideCenterPlay: {
    type: Boolean,
    default: false,
  },
  /** 左右快轉區對齊影片實際畫面，而不是整片黑底。 */
  alignToFrame: {
    type: Boolean,
    default: false,
  },
})

const emit = defineEmits(['play', 'pause', 'seek-back', 'seek-forward', 'center-click'])

const hostHovered = ref(false)
const overlayHovered = ref(false)
const activeZone = ref(null)
const currentTime = ref(0)
const longPressActive = ref(false)
const longPressRate = ref(2)
let boundHost = null
let boundVideo = null
let longPressDelayTimer = null
let seekTickTimer = null
let pressedZone = null
let pressedAt = 0
let resumeAfterLongPress = false
let suppressNextClick = false
const frameStyle = ref(null)
let frameResizeObserver = null
let frameMutationObserver = null
const frameVideos = new Set()

function contentFrameStyle(video, host) {
  const hostRect = host.getBoundingClientRect()
  const rect = video.getBoundingClientRect()
  const videoWidth = video.videoWidth
  const videoHeight = video.videoHeight
  if (!videoWidth || !videoHeight || !rect.width || !rect.height) return null
  const elementRatio = rect.width / rect.height
  const videoRatio = videoWidth / videoHeight
  let width = rect.width
  let height = rect.height
  let left = rect.left
  let top = rect.top
  if (videoRatio > elementRatio) {
    height = rect.width / videoRatio
    top = rect.top + (rect.height - height) / 2
  } else if (videoRatio < elementRatio) {
    width = rect.height * videoRatio
    left = rect.left + (rect.width - width) / 2
  }
  return {
    top: `${top - hostRect.top}px`,
    left: `${left - hostRect.left}px`,
    width: `${width}px`,
    height: `${height}px`,
    right: 'auto',
    bottom: 'auto',
  }
}

function measureFrame() {
  if (!props.alignToFrame) {
    frameStyle.value = null
    return
  }
  const host = resolveHostElement()
  const video = host?.querySelector?.('video[data-reel-current="true"]')
  frameStyle.value = host && video ? contentFrameStyle(video, host) : null
}

function watchFrameVideo(video) {
  if (!video || frameVideos.has(video)) return
  frameVideos.add(video)
  frameResizeObserver?.observe(video)
  video.addEventListener('loadedmetadata', measureFrame)
}

function releaseFrameTracking() {
  frameResizeObserver?.disconnect()
  frameResizeObserver = null
  frameMutationObserver?.disconnect()
  frameMutationObserver = null
  frameVideos.forEach((video) => video.removeEventListener('loadedmetadata', measureFrame))
  frameVideos.clear()
  frameStyle.value = null
}

function bindFrameTracking() {
  releaseFrameTracking()
  if (!props.alignToFrame) return
  const host = resolveHostElement()
  if (!host) return
  if (typeof ResizeObserver !== 'undefined') {
    frameResizeObserver = new ResizeObserver(() => measureFrame())
    frameResizeObserver.observe(host)
  }
  host.querySelectorAll('video').forEach(watchFrameVideo)
  if (typeof MutationObserver !== 'undefined') {
    frameMutationObserver = new MutationObserver(() => {
      host.querySelectorAll('video').forEach(watchFrameVideo)
      measureFrame()
    })
    frameMutationObserver.observe(host, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['data-reel-current', 'src'],
    })
  }
  measureFrame()
}

function resolveHostElement() {
  const raw = props.hostRef
  if (!raw) return null
  return unref(raw) ?? raw
}

function onHostPointerEnter() {
  hostHovered.value = true
  bindVideo(resolveVideoElement())
}

function onHostPointerLeave() {
  hostHovered.value = false
  if (!pressedZone) activeZone.value = null
  const active = document.activeElement
  if (active?.closest?.('.theater-center-play-btn')) {
    active.blur()
  }
}

function unbindHost(host) {
  if (!host) return
  host.removeEventListener('pointerenter', onHostPointerEnter)
  host.removeEventListener('pointerleave', onHostPointerLeave)
}

function resolveVideoElement() {
  const host = resolveHostElement()
  if (!host) return null
  return (
    host.querySelector?.('video[data-reel-current="true"]') ??
    host.querySelector?.('.theater-video--active') ??
    host.querySelector?.('.quad-theater-video') ??
    host.querySelector?.('video') ??
    null
  )
}

function syncCurrentTime() {
  const value = Number(boundVideo?.currentTime)
  currentTime.value = Number.isFinite(value) ? Math.max(0, value) : 0
}

function bindVideo(video) {
  if (video === boundVideo) {
    syncCurrentTime()
    return
  }
  boundVideo?.removeEventListener('timeupdate', syncCurrentTime)
  boundVideo = video
  boundVideo?.addEventListener('timeupdate', syncCurrentTime)
  syncCurrentTime()
}

function bindHost(host) {
  unbindHost(boundHost)
  boundHost = host
  hostHovered.value = Boolean(host?.matches?.(':hover'))
  bindVideo(host?.querySelector?.('video') ?? null)
  if (!host) {
    releaseFrameTracking()
    return
  }
  host.addEventListener('pointerenter', onHostPointerEnter)
  host.addEventListener('pointerleave', onHostPointerLeave)
  bindFrameTracking()
}

watch(
  () => resolveHostElement(),
  (host) => bindHost(host),
  { flush: 'post' }
)

watch(
  () => props.show,
  (visible) => {
    if (!visible) {
      hostHovered.value = false
      overlayHovered.value = false
    }
  }
)

onBeforeUnmount(() => {
  finishLongPress(false)
  releaseFrameTracking()
  unbindHost(boundHost)
  bindVideo(null)
  boundHost = null
})

function onCenterPlayButtonClick() {
  if (consumeSuppressedClick()) return
  if (props.paused) {
    emit('play')
    return
  }
  emit('pause')
}

function onCenterPlayPointerUp() {
  if (suppressNextClick) return
  suppressNextClick = true
  if (props.paused) emit('play')
  else emit('pause')
}

function onCenterPointerUp() {
  if (suppressNextClick) return
  onCenterClick()
  suppressNextClick = true
}

const centerPlayAriaLabel = computed(() => {
  if (props.paused) return props.label
  return '暫停'
})

const targetTime = computed(() => {
  if (longPressActive.value) return formatVideoTime(currentTime.value)
  const direction = activeZone.value === 'back' ? -1 : 1
  const duration = Number(boundVideo?.duration)
  const target = clampSeekTime(currentTime.value, direction * SEEK_STEP_SECONDS, duration)
  return formatVideoTime(target)
})

function seekVideoBy(deltaSeconds) {
  const video = resolveVideoElement()
  if (!video || !Number.isFinite(video.currentTime)) return
  const duration = Number(video.duration)
  video.currentTime = clampSeekTime(video.currentTime, deltaSeconds, duration)
  bindVideo(video)
}

let savedPlaybackRate = 1

function tickLongPress() {
  if (pressedZone !== 'back') return
  longPressRate.value = getHoldSeekRate()
  seekVideoBy(-longPressRate.value * (SEEK_TICK_MS / 1000))
}

function restoreHeldPlayback() {
  const video = resolveVideoElement()
  if (!video) return
  video.playbackRate = savedPlaybackRate || 1
}

function startLongPress() {
  const video = resolveVideoElement()
  if (!video || !pressedZone) return
  bindVideo(video)
  resumeAfterLongPress = !video.paused
  longPressActive.value = true
  longPressRate.value = getHoldSeekRate()
  if (pressedZone === 'forward') {
    savedPlaybackRate = video.playbackRate > 0 ? video.playbackRate : 1
    const applyRate = () => {
      if (pressedZone === 'forward') video.playbackRate = longPressRate.value
    }
    applyRate()
    if (video.paused) video.play().then(applyRate).catch(() => {})
    return
  }
  video.pause()
  tickLongPress()
  seekTickTimer = window.setInterval(tickLongPress, SEEK_TICK_MS)
}

function clearLongPressTimers() {
  if (longPressDelayTimer != null) window.clearTimeout(longPressDelayTimer)
  if (seekTickTimer != null) window.clearInterval(seekTickTimer)
  longPressDelayTimer = null
  seekTickTimer = null
}

function finishLongPress(restorePlayback = true) {
  const wasLongPress = longPressActive.value
  clearLongPressTimers()
  pressedZone = null
  longPressActive.value = false
  longPressRate.value = 2
  if (!wasLongPress) return
  restoreHeldPlayback()
  suppressNextClick = true
  const video = resolveVideoElement()
  if (restorePlayback && resumeAfterLongPress) video?.play().catch(() => {})
  else if (!resumeAfterLongPress) video?.pause()
  resumeAfterLongPress = false
}

function onSeekPointerDown(event, zone) {
  if (event.button !== 0) return
  bindVideo(resolveVideoElement())
  activeZone.value = zone
  pressedZone = zone
  pressedAt = performance.now()
  suppressNextClick = false
  event.currentTarget.setPointerCapture?.(event.pointerId)
  longPressDelayTimer = window.setTimeout(startLongPress, LONG_PRESS_DELAY_MS)
}

function onSeekPointerUp() {
  const zone = pressedZone
  const wasLongPress = longPressActive.value
  finishLongPress()
  if (wasLongPress || !zone) return
  suppressNextClick = true
  emit(zone === 'back' ? 'seek-back' : 'seek-forward')
}

function onSeekPointerCancel() {
  finishLongPress()
  window.setTimeout(() => {
    suppressNextClick = false
  }, 0)
}

function onSeekClick(zone) {
  if (consumeSuppressedClick()) return
  emit(zone === 'back' ? 'seek-back' : 'seek-forward')
}

defineExpose({ abortActivePointer })

function onZonePointerEnter(zone) {
  activeZone.value = zone
  bindVideo(resolveVideoElement())
}

function onZonePointerLeave() {
  if (!pressedZone) activeZone.value = null
}

function consumeSuppressedClick() {
  if (!suppressNextClick) return false
  suppressNextClick = false
  return true
}

function abortActivePointer() {
  const wasLongPress = longPressActive.value
  clearLongPressTimers()
  pressedZone = null
  activeZone.value = null
  longPressActive.value = false
  longPressRate.value = 2
  if (wasLongPress) restoreHeldPlayback()
  resumeAfterLongPress = false
  suppressNextClick = true
}

function onCenterClick() {
  if (consumeSuppressedClick()) return
  if (props.paused) {
    emit('play')
    return
  }
  if (props.centerActionWhenPlaying) emit('center-click')
  emit('pause')
}

const centerPlayVisible = computed(
  () =>
    props.show &&
    !props.hideCenterPlay &&
    (hostHovered.value || overlayHovered.value || (props.coarseSeek && props.paused))
)
</script>

<template>
  <div
    v-if="show"
    class="theater-seek-overlay absolute inset-0 z-20 pointer-events-none"
    :class="{ 'theater-seek-overlay--coarse': coarseSeek }"
    :style="controlsReserve ? { '--theater-controls-reserve': controlsReserve } : undefined"
    @pointerenter="overlayHovered = true"
    @pointerleave="overlayHovered = false"
  >
    <div
      class="theater-seek-row absolute flex pointer-events-none"
      :class="frameStyle ? 'theater-seek-row--frame' : 'inset-x-0 top-0'"
      :style="frameStyle || undefined"
      aria-hidden="false"
    >
      <button
        type="button"
        class="theater-seek-zone theater-seek-zone--back relative h-full w-[30%] shrink-0 cursor-pointer border-0 bg-transparent p-0 pointer-events-auto"
        :class="{ 'theater-seek-zone--active': activeZone === 'back' }"
        aria-label="倒轉 10 秒"
        @pointerenter="onZonePointerEnter('back')"
        @pointerleave="onZonePointerLeave"
        @pointerdown.stop.prevent="onSeekPointerDown($event, 'back')"
        @pointerup.stop="onSeekPointerUp"
        @pointercancel.stop="onSeekPointerCancel"
        @click.stop="onSeekClick('back')"
      >
        <span
          v-if="activeZone === 'back'"
          class="theater-seek-hint pointer-events-none absolute inset-0 flex items-center justify-center"
        >
          <span
            class="flex min-w-24 flex-col items-center gap-1 rounded-full border border-white/30 bg-black/75 px-4 py-3 text-white shadow-lg backdrop-blur-md"
          >
            <img
              v-if="previewImageUrl"
              :src="previewImageUrl"
              alt=""
              class="mb-1 h-14 w-24 rounded-md object-cover"
            />
            <svg
              class="h-7 w-7 text-white"
              fill="none"
              stroke="currentColor"
              viewBox="0 0 24 24"
              aria-hidden="true"
            >
              <path
                stroke-linecap="round"
                stroke-linejoin="round"
                stroke-width="2"
                d="M9 7 4 12l5 5m-5-5h9a5 5 0 0 1 5 5"
              />
            </svg>
            <span class="text-sm font-semibold">
              {{ longPressActive ? `倒轉中 ${longPressRate}×` : '倒轉 10 秒' }}
            </span>
            <span class="text-xs text-white/80">{{
              longPressActive ? targetTime : `目標 ${targetTime}`
            }}</span>
          </span>
        </span>
      </button>
      <button
        type="button"
        class="theater-seek-zone theater-seek-zone--center h-full w-[40%] shrink-0 cursor-pointer border-0 bg-transparent p-0 pointer-events-auto"
        :aria-label="paused ? label : '暫停'"
        @click.stop="onCenterClick"
        @pointerup.stop="onCenterPointerUp"
      />
      <button
        type="button"
        class="theater-seek-zone theater-seek-zone--forward relative h-full w-[30%] shrink-0 cursor-pointer border-0 bg-transparent p-0 pointer-events-auto"
        :class="{ 'theater-seek-zone--active': activeZone === 'forward' }"
        aria-label="快進 10 秒"
        @pointerenter="onZonePointerEnter('forward')"
        @pointerleave="onZonePointerLeave"
        @pointerdown.stop.prevent="onSeekPointerDown($event, 'forward')"
        @pointerup.stop="onSeekPointerUp"
        @pointercancel.stop="onSeekPointerCancel"
        @click.stop="onSeekClick('forward')"
      >
        <span
          v-if="activeZone === 'forward'"
          class="theater-seek-hint pointer-events-none absolute inset-0 flex items-center justify-center"
        >
          <span
            class="flex min-w-24 flex-col items-center gap-1 rounded-full border border-white/30 bg-black/75 px-4 py-3 text-white shadow-lg backdrop-blur-md"
          >
            <img
              v-if="previewImageUrl"
              :src="previewImageUrl"
              alt=""
              class="mb-1 h-14 w-24 rounded-md object-cover"
            />
            <svg
              class="h-7 w-7 text-white"
              fill="none"
              stroke="currentColor"
              viewBox="0 0 24 24"
              aria-hidden="true"
            >
              <path
                stroke-linecap="round"
                stroke-linejoin="round"
                stroke-width="2"
                d="m15 7 5 5-5 5m5-5h-9a5 5 0 0 0-5 5"
              />
            </svg>
            <span class="text-sm font-semibold">
              {{ longPressActive ? `快進中 ${longPressRate}×` : '快進 10 秒' }}
            </span>
            <span class="text-xs text-white/80">{{
              longPressActive ? targetTime : `目標 ${targetTime}`
            }}</span>
          </span>
        </span>
      </button>
    </div>
    <div
      class="theater-center-play-anchor pointer-events-none absolute inset-x-0 top-0 flex items-center justify-center"
    >
      <div
        class="pointer-events-auto flex h-20 w-20 items-center justify-center"
        @pointerenter="overlayHovered = true"
        @pointerleave="overlayHovered = false"
      >
        <button
          type="button"
          class="theater-center-play-btn group flex h-16 w-16 items-center justify-center rounded-full border border-white/40 bg-black/75 text-white shadow-lg backdrop-blur-md transition-all duration-200 hover:scale-110 focus:outline-none focus-visible:ring-2 focus-visible:ring-white"
          :class="{ 'theater-center-play-btn--visible': centerPlayVisible }"
          :aria-label="centerPlayAriaLabel"
          @pointerup.stop="onCenterPlayPointerUp"
          @click.stop="onCenterPlayButtonClick"
        >
          <svg
            class="ml-0.5 h-7 w-7 drop-shadow-md transition-transform duration-200 group-hover:scale-105"
            fill="currentColor"
            viewBox="0 0 24 24"
            aria-hidden="true"
          >
            <path v-if="paused" d="M8 5v14l11-7z" />
            <path v-else d="M7 5h4v14H7zm6 0h4v14h-4z" />
          </svg>
        </button>
      </div>
    </div>
  </div>
</template>

<style>
.theater-seek-overlay {
  /* 預留原生 controls（進度條、音量、全螢幕）可點區，左右快進區不得延伸至此 */
  --theater-controls-reserve: 5rem;
}

.theater-seek-row,
.theater-center-play-anchor {
  bottom: var(--theater-controls-reserve);
}

.theater-seek-row--frame {
  bottom: auto;
}

.theater-seek-zone {
  transition: background-color 0.2s ease;
}

.theater-seek-zone--back.theater-seek-zone--active {
  background: linear-gradient(
    to right,
    var(--bg-black-40) 0%,
    color-mix(in srgb, var(--bg-black-40) 65%, transparent) 55%,
    transparent 100%
  );
}

.theater-seek-zone--forward.theater-seek-zone--active {
  background: linear-gradient(
    to left,
    var(--bg-black-40) 0%,
    color-mix(in srgb, var(--bg-black-40) 65%, transparent) 55%,
    transparent 100%
  );
}

.theater-seek-hint {
  animation: theater-seek-hint-in 0.16s ease-out;
}

@keyframes theater-seek-hint-in {
  from {
    opacity: 0;
    transform: scale(0.94);
  }
  to {
    opacity: 1;
    transform: scale(1);
  }
}

.theater-center-play-btn {
  opacity: 0;
  pointer-events: none;
  transform: scale(0.92);
  transition:
    opacity 0.2s ease,
    transform 0.2s ease;
}

.theater-center-play-btn--visible {
  opacity: 1;
  pointer-events: auto;
  transform: scale(1);
}

@media (max-width: 767px), ((hover: none) and (pointer: coarse)) {
  .theater-seek-overlay {
    display: none;
  }

  .theater-seek-overlay.theater-seek-overlay--coarse {
    display: flex;
    flex-direction: column;
  }

  /* 暫停時影片會關掉點擊，好讓電腦版中央鈕接收；手機改回原生控制列 */
  .theater-video-host > video:not(.theater-video--inactive),
  .quad-theater-video-host > video {
    pointer-events: auto;
  }

  /* 瀏覽器暫停時會在畫面中央再畫一顆大播放鈕 */
  video::-webkit-media-controls-overlay-play-button,
  video::-webkit-media-controls-start-playback-button {
    display: none !important;
    width: 0 !important;
    height: 0 !important;
    opacity: 0 !important;
    pointer-events: none !important;
  }
}
</style>

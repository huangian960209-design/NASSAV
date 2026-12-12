<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { RouterLink } from 'vue-router'
import { downloadApi, resourceApi } from '../../api/index.js'
import { usePlaybackProgress } from '../../composables/usePlaybackProgress.js'
import { shouldOfferResume } from '../../lib/playback-progress.js'
import {
  attachNoteRangePlaybackWatcher,
  resolveTheaterSegmentRanges,
} from '../../lib/note-range-playback.js'
import { presetSegmentsToRangeMarkers } from '../../lib/saved-playback-queues.js'
import { extractNoteTimelineMarkers } from '../../lib/timestamps.js'
import { isKeyboardPlaybackToggle, keyboardSeekDelta } from '../../lib/video-seek.js'
import {
  channelPercentFromGain,
  clampVolumePercent,
  quadChannelGain,
} from '../../lib/quad-volume.js'
import CustomSelect from '../CustomSelect.vue'
import QuadVolumeMixer from './QuadVolumeMixer.vue'
import TheaterCenterPlayOverlay from './TheaterCenterPlayOverlay.vue'
import VideoTimestampMarkerBar from '../VideoTimestampMarkerBar.vue'
import ProgressScrubPreviewOverlay from '../ProgressScrubPreviewOverlay.vue'
import { usePlaybackQueueStore } from '../../stores/playbackQueue.js'
import { useToastStore } from '../../stores/toast.js'
import { storeToRefs } from 'pinia'
import { useDesktopWindowStore } from '../../stores/desktopWindow.js'

const queue = usePlaybackQueueStore()
const { borderless: desktopBorderless } = storeToRefs(useDesktopWindowStore())
const toastStore = useToastStore()

/** 單格音效模式時，哪一格有聲音（由播放鈕觸發，非點格） */
const focusedSlot = ref(0)
/** 側欄點選佇列項目時，要指定到哪一格 */
const assignTargetSlot = ref(0)
const videoRefs = ref([null, null, null, null])
const videoHostRefs = ref([null, null, null, null])
const slotPaused = ref([true, true, true, true])
const slotNoteMarkers = ref([[], [], [], []])
const slotVideoDuration = ref([0, 0, 0, 0])
const slotVideoCurrentTime = ref([0, 0, 0, 0])
const loadToken = ref(0)
/** @type {Array<(() => void) | null>} */
const slotSegmentDetach = [null, null, null, null]
const queueSidebarOpen = ref(true)
const headerToolbarOpen = ref(true)
/** @type {import('vue').Ref<'focused' | 'all' | 'none'>} */
const audioMode = ref('focused')
const masterVolume = ref(100)
const slotVolumes = ref([100, 100, 100, 100])
const volumePanelOpen = ref(true)
const slotVolumeRestore = [100, 100, 100, 100]
let masterVolumeRestore = 100
/** @type {WeakMap<HTMLMediaElement, number>} */
const appliedGain = new WeakMap()

const slotLabels = ['左上', '右上', '左下', '右下']

const allSoundEnabled = computed(() => audioMode.value === 'all')

const slotForcedMute = computed(() =>
  [0, 1, 2, 3].map((slot) => {
    if (audioMode.value === 'none') return true
    if (audioMode.value === 'focused') return slot !== focusedSlot.value
    return false
  })
)

const queueSelectOptions = computed(() => {
  const options = [{ value: -1, label: '（未指定）' }]
  queue.items.forEach((item, index) => {
    const suffix = item.hasVideo ? '' : ' · 未下載'
    options.push({
      value: index,
      label: `${item.avid}${suffix}`,
      disabled: !item.hasVideo,
    })
  })
  return options
})

const filledSlotCount = computed(() => queue.quadSlotIndices.filter((index) => index >= 0).length)

function slotItem(slot) {
  const index = queue.quadSlotIndices[slot]
  if (index == null || index < 0) return null
  return queue.items[index] || null
}

function streamUrlForSlot(slot) {
  const item = slotItem(slot)
  return item?.hasVideo ? downloadApi.getStreamUrl(item.avid) : ''
}

function videoMatchesStream(video, url) {
  if (!video?.currentSrc || !url) return false
  try {
    const actual = new URL(video.currentSrc, window.location.href)
    const expected = new URL(url, window.location.href)
    return actual.pathname === expected.pathname
  } catch {
    return false
  }
}

function progressAvidForSlot(slot) {
  const item = slotItem(slot)
  const video = videoRefs.value[slot]
  const url = streamUrlForSlot(slot)
  if (!item?.avid || !videoMatchesStream(video, url)) return ''
  return item.avid
}

for (let slot = 0; slot < 4; slot += 1) {
  usePlaybackProgress(
    computed(() => progressAvidForSlot(slot)),
    computed(() => videoRefs.value[slot] ?? null)
  )
}

const slotResumeSeconds = [0, 0, 0, 0]

function onKeydown(event) {
  if (!queue.theaterOpen || !queue.isQuadTheater) return
  if (event.key === 'Escape') {
    closeQuadTheater()
    return
  }
  if (isKeyboardPlaybackToggle(event)) {
    event.preventDefault()
    const slot = focusedSlot.value
    const video = videoRefs.value[slot]
    if (video?.paused) void playSlot(slot)
    else pauseSlot(slot)
    return
  }
  const delta = keyboardSeekDelta(event)
  if (!delta) return
  event.preventDefault()
  seekSlotByDelta(focusedSlot.value, delta)
}

onMounted(() => {
  document.addEventListener('keydown', onKeydown)
})

onBeforeUnmount(() => {
  document.removeEventListener('keydown', onKeydown)
  document.body.classList.remove('theater-mode-open')
  clearAllSegmentPlaybacks()
  pauseAllVideos()
  for (const video of videoRefs.value) {
    if (!video) continue
    video.pause()
    video.removeAttribute('src')
    video.load()
  }
})

watch(
  () => queue.theaterOpen && queue.isQuadTheater,
  (open) => {
    document.body.classList.toggle('theater-mode-open', open)
    if (open) {
      queueSidebarOpen.value = true
      headerToolbarOpen.value = true
      audioMode.value = 'focused'
      void syncAllVideos()
    } else pauseAllVideos()
  },
  { immediate: true }
)

function toggleQueueSidebar() {
  queueSidebarOpen.value = !queueSidebarOpen.value
}

function toggleHeaderToolbar() {
  headerToolbarOpen.value = !headerToolbarOpen.value
}

watch(
  () => [...queue.quadSlotIndices],
  () => {
    if (queue.theaterOpen && queue.isQuadTheater) void syncAllVideos()
  }
)

watch(
  () => queue.playSegmentsOnly,
  () => {
    if (queue.theaterOpen && queue.isQuadTheater) void syncAllVideos()
  }
)

watch(focusedSlot, () => {
  if (audioMode.value === 'focused') applyAudioFocus()
})

function setVideoRef(slot, element) {
  videoRefs.value[slot] = element
}

function setVideoHostRef(slot, element) {
  videoHostRefs.value[slot] = element
}

function clearSlotSegmentPlayback(slot) {
  slotSegmentDetach[slot]?.()
  slotSegmentDetach[slot] = null
}

function clearAllSegmentPlaybacks() {
  for (let slot = 0; slot < 4; slot += 1) {
    clearSlotSegmentPlayback(slot)
  }
}

function resolveSegmentRangesForSlot(slot) {
  const item = slotItem(slot)
  if (!item) return null
  return resolveTheaterSegmentRanges({
    presetSegments: item.presetSegments,
    playSegmentsOnly: queue.playSegmentsOnly,
    noteMarkers: slotNoteMarkers.value[slot],
  })
}

function slotHasMarkerBar(slot) {
  const markers = slotNoteMarkers.value[slot]
  const duration = slotVideoDuration.value[slot]
  return duration > 0 && Array.isArray(markers) && markers.length > 0
}

function syncSlotPlaybackClock(slot) {
  const video = videoRefs.value[slot]
  if (!video || !Number.isFinite(video.currentTime)) return
  const next = [...slotVideoCurrentTime.value]
  next[slot] = video.currentTime
  slotVideoCurrentTime.value = next
}

function syncSlotVideoDuration(slot) {
  const video = videoRefs.value[slot]
  if (!video || !Number.isFinite(video.duration) || video.duration <= 0) return
  const next = [...slotVideoDuration.value]
  next[slot] = video.duration
  slotVideoDuration.value = next
  applyAudioFocus()
}

async function seekSlotVideo(slot, seconds) {
  const video = videoRefs.value[slot]
  if (!video) return
  clearSlotSegmentPlayback(slot)
  video.currentTime = Math.max(0, Number(seconds) || 0)
  syncSlotPlaybackClock(slot)
  try {
    await video.play()
    focusSlot(slot)
  } catch {
    /* ignore */
  }
}

function startSlotSegmentPlayback(slot, video, ranges) {
  clearSlotSegmentPlayback(slot)
  const token = loadToken.value

  const begin = () => {
    if (token !== loadToken.value) return
    slotSegmentDetach[slot] = attachNoteRangePlaybackWatcher(video, ranges, {
      onEmpty: () => clearSlotSegmentPlayback(slot),
      onAllRangesFinished: () => {
        clearSlotSegmentPlayback(slot)
        markSlotPaused(slot, true)
      },
    })
  }

  if (video.readyState >= 1) begin()
  else video.addEventListener('loadedmetadata', begin, { once: true })
}

async function loadSlotMetadata(slot, token) {
  const item = slotItem(slot)
  const nextMarkers = [...slotNoteMarkers.value]
  const nextDuration = [...slotVideoDuration.value]
  if (!item?.avid) {
    slotResumeSeconds[slot] = 0
    nextMarkers[slot] = []
    nextDuration[slot] = 0
    slotNoteMarkers.value = nextMarkers
    slotVideoDuration.value = nextDuration
    return
  }

  try {
    const resp = await resourceApi.getMetadata(item.avid, true)
    if (token !== loadToken.value) return
    const meta = resp.data
    slotResumeSeconds[slot] = Number(meta?.playback_position_seconds || 0)
    let markers = extractNoteTimelineMarkers(meta?.user_note || '')
    if (item.presetSegments?.length) {
      markers = presetSegmentsToRangeMarkers(item.presetSegments)
    }
    nextMarkers[slot] = markers
    const metaDur = Number(meta?.duration)
    if (Number.isFinite(metaDur) && metaDur > 0) {
      nextDuration[slot] = metaDur
    } else {
      nextDuration[slot] = 0
    }
  } catch {
    slotResumeSeconds[slot] = 0
    nextMarkers[slot] = []
  }

  if (token !== loadToken.value) return
  slotNoteMarkers.value = nextMarkers
  slotVideoDuration.value = nextDuration
}

function applySlotResume(slot) {
  const video = videoRefs.value[slot]
  const url = streamUrlForSlot(slot)
  if (!videoMatchesStream(video, url)) return
  if (resolveSegmentRangesForSlot(slot)?.length) return
  const position = slotResumeSeconds[slot]
  const duration = slotVideoDuration.value[slot] || video.duration || 0
  if (!shouldOfferResume(position, duration)) return
  video.currentTime = position
}

function scheduleSlotResume(slot, token) {
  const video = videoRefs.value[slot]
  if (!video) return
  const apply = () => {
    if (token !== loadToken.value) return
    applySlotResume(slot)
  }
  if (video.readyState >= 1) apply()
  else video.addEventListener('loadedmetadata', apply, { once: true })
}

async function beginSlotPlayback(slot) {
  const video = videoRefs.value[slot]
  if (!video || !streamUrlForSlot(slot)) return
  clearSlotSegmentPlayback(slot)
  const ranges = resolveSegmentRangesForSlot(slot)
  if (ranges?.length) {
    startSlotSegmentPlayback(slot, video, ranges)
    return
  }
  await video.play()
}

function applyAudioFocus() {
  for (let slot = 0; slot < 4; slot += 1) {
    const video = videoRefs.value[slot]
    if (!video) continue
    const gain = quadChannelGain(masterVolume.value, slotVolumes.value[slot])
    appliedGain.set(video, gain)
    if (Math.abs(video.volume - gain) > 0.001) video.volume = gain
    if (audioMode.value === 'all') {
      video.muted = false
    } else if (audioMode.value === 'none') {
      video.muted = true
    } else {
      video.muted = slot !== focusedSlot.value
    }
  }
}

function setMasterVolume(value) {
  const next = clampVolumePercent(value)
  masterVolume.value = next
  if (next > 0) masterVolumeRestore = next
  applyAudioFocus()
}

function setSlotVolume(slot, value) {
  if (slot < 0 || slot > 3) return
  const next = [...slotVolumes.value]
  next[slot] = clampVolumePercent(value)
  slotVolumes.value = next
  if (next[slot] > 0) slotVolumeRestore[slot] = next[slot]
  applyAudioFocus()
}

function toggleMasterMute() {
  if (masterVolume.value > 0) {
    masterVolumeRestore = masterVolume.value
    masterVolume.value = 0
  } else {
    masterVolume.value = masterVolumeRestore > 0 ? masterVolumeRestore : 100
  }
  applyAudioFocus()
}

function toggleSlotMute(slot) {
  if (slot < 0 || slot > 3) return
  const next = [...slotVolumes.value]
  if (next[slot] > 0) {
    slotVolumeRestore[slot] = next[slot]
    next[slot] = 0
  } else {
    next[slot] = slotVolumeRestore[slot] > 0 ? slotVolumeRestore[slot] : 100
  }
  slotVolumes.value = next
  applyAudioFocus()
}

function onMixerSlotVolume(payload) {
  setSlotVolume(payload?.slot, payload?.value)
}

function onSlotVolumeChange(slot) {
  const video = videoRefs.value[slot]
  if (!video) return
  const expected = appliedGain.get(video)
  if (expected != null && Math.abs(video.volume - expected) < 0.02) return
  if (masterVolume.value <= 0) {
    applyAudioFocus()
    return
  }
  appliedGain.set(video, video.volume)
  setSlotVolume(slot, channelPercentFromGain(masterVolume.value, video.volume))
}

function enableAllAudio() {
  audioMode.value = 'all'
  applyAudioFocus()
}

function focusSlot(slot) {
  focusedSlot.value = slot
  audioMode.value = 'focused'
  applyAudioFocus()
}

function markSlotPaused(slot, paused) {
  if (slot < 0 || slot > 3) return
  const next = [...slotPaused.value]
  next[slot] = paused
  slotPaused.value = next
}

function onSlotPlay(slot) {
  markSlotPaused(slot, false)
  applyAudioFocus()
}

function onSlotPause(slot) {
  markSlotPaused(slot, true)
}

async function playSlot(slot) {
  focusSlot(slot)
  try {
    await beginSlotPlayback(slot)
  } catch {
    toastStore.warning(`${slotItem(slot)?.avid || '影片'} 無法播放，請再試一次`)
  }
}

function pauseSlot(slot) {
  clearSlotSegmentPlayback(slot)
  videoRefs.value[slot]?.pause()
}

function seekSlotByDelta(slot, deltaSeconds) {
  const video = videoRefs.value[slot]
  if (!video) return
  const duration = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : null
  let next = video.currentTime + Number(deltaSeconds)
  if (duration != null) next = Math.min(Math.max(0, next), duration)
  else next = Math.max(0, next)
  video.currentTime = next
}

function toggleGlobalAudio() {
  audioMode.value = audioMode.value === 'all' ? 'none' : 'all'
  applyAudioFocus()
}

function pauseAllVideos() {
  for (const video of videoRefs.value) {
    video?.pause()
  }
}

async function playAllVideos() {
  applyAudioFocus()
  const results = await Promise.allSettled(
    videoRefs.value.map((video, slot) => {
      if (!video || !streamUrlForSlot(slot)) return Promise.resolve()
      return beginSlotPlayback(slot)
    })
  )
  const failed = results.filter((result) => result.status === 'rejected').length
  if (failed > 0) {
    toastStore.warning('部分影片需要您點一下播放列才能開始')
  }
}

function pauseAll() {
  clearAllSegmentPlaybacks()
  pauseAllVideos()
}

function closeQuadTheater() {
  pauseAllVideos()
  queue.closeTheater()
}

function switchToSingle() {
  pauseAllVideos()
  const firstFilled = queue.quadSlotIndices.findIndex((index) => index >= 0)
  if (firstFilled >= 0) {
    queue.playAt(queue.quadSlotIndices[firstFilled])
  }
  queue.switchToSingleTheater()
}

function markAssignTarget(slot) {
  assignTargetSlot.value = slot
}

function onCellMouseLeave(event) {
  const cell = event.currentTarget
  if (!(cell instanceof HTMLElement)) return
  const active = document.activeElement
  if (active instanceof HTMLElement && cell.contains(active)) {
    active.blur()
  }
}

function onSlotSelectChange(slot, value) {
  markAssignTarget(slot)
  const queueIndex = Number(value)
  if (!queue.setQuadSlot(slot, queueIndex)) {
    toastStore.warning('無法指定此格影片')
  }
}

function autoFillSlots() {
  const start = queue.quadSlotIndices.find((index) => index >= 0) ?? queue.currentIndex
  queue.refillQuadSlotsFromQueue(start >= 0 ? start : 0)
  toastStore.info('已依佇列順序重新填滿四格')
}

async function syncAllVideos() {
  const token = ++loadToken.value
  clearAllSegmentPlaybacks()
  await nextTick()
  if (token !== loadToken.value) return

  applyAudioFocus()
  const resumeAfterLoad = [false, false, false, false]

  for (let slot = 0; slot < 4; slot += 1) {
    const video = videoRefs.value[slot]
    const url = streamUrlForSlot(slot)
    if (!video) continue
    if (!url) {
      video.removeAttribute('src')
      video.load()
      slotResumeSeconds[slot] = 0
      const nextMarkers = [...slotNoteMarkers.value]
      const nextDuration = [...slotVideoDuration.value]
      nextMarkers[slot] = []
      nextDuration[slot] = 0
      slotNoteMarkers.value = nextMarkers
      slotVideoDuration.value = nextDuration
      continue
    }
    if (!videoMatchesStream(video, url)) {
      video.src = url
      video.load()
      resumeAfterLoad[slot] = true
    }
    video.pause()
    markSlotPaused(slot, true)
  }

  await Promise.all([0, 1, 2, 3].map((slot) => loadSlotMetadata(slot, token)))
  if (token !== loadToken.value) return
  resumeAfterLoad.forEach((shouldResume, slot) => {
    if (shouldResume) scheduleSlotResume(slot, token)
  })
}

function handleVideoError(slot) {
  const item = slotItem(slot)
  toastStore.error(`${item?.avid || '影片'} 無法播放`)
}
</script>

<template>
  <Teleport to="body">
    <div
      v-if="queue.theaterOpen && queue.isQuadTheater"
      class="quad-theater-overlay fixed inset-0 z-[100] flex flex-col bg-[color-mix(in_srgb,var(--bg-primary)_98%,transparent)] backdrop-blur-md"
      role="dialog"
      aria-modal="true"
      aria-label="四格劇院模式"
    >
      <div
        v-if="!headerToolbarOpen"
        class="flex shrink-0 items-center justify-between gap-3 border-b border-white/10 bg-primary px-3 py-2 md:px-4"
      >
        <p class="m-0 min-w-0 truncate text-xs text-text-muted md:text-sm">
          四格劇院 · 同時播放 {{ filledSlotCount }} / 4 部
        </p>
        <div class="flex shrink-0 items-center gap-2">
          <button
            type="button"
            class="inline-flex items-center justify-center rounded-lg border border-white/10 bg-secondary p-2 text-text-muted transition-colors duration-200 hover:bg-white/10 hover:text-text-primary"
            aria-label="展開工具列"
            title="展開工具列"
            @click="toggleHeaderToolbar"
          >
            <svg class="h-5 w-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path
                stroke-linecap="round"
                stroke-linejoin="round"
                stroke-width="2"
                d="M19 9l-7 7-7-7"
              />
            </svg>
          </button>
          <button
            type="button"
            class="inline-flex items-center justify-center rounded-lg border border-white/10 bg-secondary p-2 text-text-primary transition-colors duration-200 hover:bg-opacity-80"
            aria-label="關閉四格劇院"
            @click="closeQuadTheater"
          >
            <svg class="h-5 w-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path
                stroke-linecap="round"
                stroke-linejoin="round"
                stroke-width="2"
                d="M6 18L18 6M6 6l12 12"
              />
            </svg>
          </button>
        </div>
      </div>

      <div
        class="quad-header-shell grid shrink-0 transition-[grid-template-rows] duration-300 ease-out"
        :class="headerToolbarOpen ? 'grid-rows-[1fr]' : 'grid-rows-[0fr]'"
        :aria-hidden="!headerToolbarOpen"
      >
        <div class="min-h-0 overflow-hidden">
          <header
            class="flex items-center justify-between gap-3 border-b border-white/10 bg-primary px-4 py-3 md:px-6"
            :class="{ 'desktop-window-drag': desktopBorderless }"
          >
            <div class="min-w-0">
              <p class="m-0 text-xs uppercase tracking-wider text-text-muted">四格劇院</p>
              <h2 class="m-0 truncate text-lg font-semibold text-text-primary">
                同時播放 {{ filledSlotCount }} / 4 部
              </h2>
              <p class="m-0 mt-0.5 text-xs text-text-muted">
                各格選單可換影片；支援備註／收藏區段；靠近中央左／右各倒轉／快進 10
                秒，點中央切換音效；播放佇列下方可調總音量與音頻 1–4
              </p>
            </div>
            <div class="flex shrink-0 flex-wrap items-center justify-end gap-2">
              <label
                class="flex cursor-pointer items-center gap-2 rounded-lg border border-white/10 bg-secondary px-3 py-2 transition-colors duration-200 hover:border-white/20"
                title="有區段時只播 [起~迄]；無區段則播整部"
              >
                <span class="hidden text-sm text-text-primary md:inline">只播放區段</span>
                <span class="quad-theater-switch shrink-0">
                  <input
                    v-model="queue.playSegmentsOnly"
                    type="checkbox"
                    class="quad-theater-switch-input sr-only"
                  />
                  <span class="quad-theater-switch-track"></span>
                </span>
              </label>
              <button
                type="button"
                class="inline-flex items-center gap-1.5 rounded-lg border border-white/10 bg-secondary px-3 py-2 text-sm text-text-primary transition-colors duration-200 hover:bg-opacity-80"
                @click="playAllVideos"
              >
                <svg class="h-4 w-4" fill="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                  <path d="M8 5v14l11-7z" />
                </svg>
                全部播放
              </button>
              <button
                type="button"
                class="inline-flex items-center gap-1.5 rounded-lg border border-white/10 bg-secondary px-3 py-2 text-sm text-text-primary transition-colors duration-200 hover:bg-opacity-80"
                @click="pauseAll"
              >
                <svg class="h-4 w-4" fill="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                  <path d="M6 5h4v14H6V5zm8 0h4v14h-4V5z" />
                </svg>
                全部暫停
              </button>
              <button
                type="button"
                class="inline-flex items-center gap-1.5 rounded-lg border px-3 py-2 text-sm transition-colors duration-200"
                :class="
                  allSoundEnabled
                    ? 'border-accent-primary/40 bg-accent-primary/15 text-text-primary hover:bg-accent-primary/25'
                    : 'border-white/10 bg-secondary text-text-primary hover:bg-opacity-80'
                "
                :aria-label="allSoundEnabled ? '全部關閉聲音' : '全部開啟聲音'"
                :title="allSoundEnabled ? '全部關閉聲音' : '全部開啟聲音'"
                @click="toggleGlobalAudio"
              >
                <svg
                  v-if="allSoundEnabled"
                  class="h-4 w-4 shrink-0"
                  fill="none"
                  stroke="currentColor"
                  viewBox="0 0 24 24"
                  aria-hidden="true"
                >
                  <path
                    stroke-linecap="round"
                    stroke-linejoin="round"
                    stroke-width="2"
                    d="M15.536 8.464a5 5 0 010 7.072m2.828-9.9a9 9 0 010 12.728M5.586 15H5a1 1 0 01-1-1v-4a1 1 0 011-1h.586l4.707-4.707A1 1 0 0112 3.586v16.828a1 1 0 01-1.707.707L5.586 15z"
                  />
                </svg>
                <svg
                  v-else
                  class="h-4 w-4 shrink-0"
                  fill="none"
                  stroke="currentColor"
                  viewBox="0 0 24 24"
                  aria-hidden="true"
                >
                  <path
                    stroke-linecap="round"
                    stroke-linejoin="round"
                    stroke-width="2"
                    d="M5.586 15H5a1 1 0 01-1-1v-4a1 1 0 011-1h.586l4.707-4.707A1 1 0 0112 3.586v16.828a1 1 0 01-1.707.707L5.586 15z"
                  />
                  <path
                    stroke-linecap="round"
                    stroke-linejoin="round"
                    stroke-width="2"
                    d="M17 14l2-2m0 0l2-2m-2 2l-2-2m2 2l2 2"
                  />
                </svg>
                <span class="hidden sm:inline">{{
                  allSoundEnabled ? '全部關聲音' : '全部開聲音'
                }}</span>
              </button>
              <button
                type="button"
                class="hidden sm:inline-flex items-center gap-1.5 rounded-lg border border-white/10 bg-secondary px-3 py-2 text-sm text-text-primary transition-colors duration-200 hover:bg-opacity-80"
                @click="autoFillSlots"
              >
                自動填格
              </button>
              <button
                type="button"
                class="inline-flex items-center gap-1.5 rounded-lg border border-accent-primary/40 bg-accent-primary/15 px-3 py-2 text-sm text-text-primary transition-colors duration-200 hover:bg-accent-primary/25"
                @click="switchToSingle"
              >
                單屏劇院
              </button>
              <button
                type="button"
                class="inline-flex items-center justify-center rounded-lg border border-white/10 bg-secondary p-2 text-text-muted transition-colors duration-200 hover:bg-white/10 hover:text-text-primary"
                aria-label="收合工具列"
                title="向上收合"
                @click="toggleHeaderToolbar"
              >
                <svg class="h-5 w-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path
                    stroke-linecap="round"
                    stroke-linejoin="round"
                    stroke-width="2"
                    d="M5 15l7-7 7 7"
                  />
                </svg>
              </button>
              <button
                type="button"
                class="inline-flex items-center justify-center rounded-lg border border-white/10 bg-secondary p-2 text-text-primary transition-colors duration-200 hover:bg-opacity-80"
                aria-label="關閉四格劇院"
                @click="closeQuadTheater"
              >
                <svg class="h-5 w-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path
                    stroke-linecap="round"
                    stroke-linejoin="round"
                    stroke-width="2"
                    d="M6 18L18 6M6 6l12 12"
                  />
                </svg>
              </button>
            </div>
          </header>
        </div>
      </div>

      <div
        class="relative flex min-h-0 flex-1 flex-col gap-3 overflow-hidden p-3 md:p-4 lg:flex-row lg:gap-0"
      >
        <div
          class="quad-theater-grid relative grid min-h-0 min-w-0 flex-1 grid-cols-1 grid-rows-4 gap-2 sm:grid-cols-2 sm:grid-rows-2 lg:pr-3"
        >
          <div
            v-for="slot in 4"
            :key="slot - 1"
            class="quad-theater-cell relative flex min-h-0 min-w-0 flex-col overflow-hidden rounded-xl border bg-black transition-colors duration-200"
            :class="
              focusedSlot === slot - 1
                ? 'border-accent-primary/60 ring-1 ring-accent-primary/40'
                : 'border-white/10'
            "
            @mouseleave="onCellMouseLeave"
          >
            <div class="relative min-h-0 flex-1">
              <div
                class="quad-theater-cell-bar absolute inset-x-0 top-0 z-30 flex items-center justify-between gap-2 border-b border-white/10 bg-[var(--bg-secondary)] px-2 py-1.5 shadow-md"
                @pointerdown.stop="markAssignTarget(slot - 1)"
              >
                <span class="shrink-0 text-xs font-medium text-text-muted">{{
                  slotLabels[slot - 1]
                }}</span>
                <CustomSelect
                  :model-value="queue.quadSlotIndices[slot - 1]"
                  :options="queueSelectOptions"
                  placeholder="選擇影片"
                  size="sm"
                  full-width
                  @update:model-value="(value) => onSlotSelectChange(slot - 1, value)"
                />
              </div>
              <div
                :ref="(el) => setVideoHostRef(slot - 1, el)"
                class="quad-theater-video-host relative z-0 h-full w-full min-h-0"
              >
                <video
                  :ref="(el) => setVideoRef(slot - 1, el)"
                  class="quad-theater-video h-full w-full"
                  :class="{
                    'pointer-events-none': slotPaused[slot - 1] && streamUrlForSlot(slot - 1),
                  }"
                  :src="streamUrlForSlot(slot - 1)"
                  controls
                  playsinline
                  preload="metadata"
                  @play="onSlotPlay(slot - 1)"
                  @pause="onSlotPause(slot - 1)"
                  @error="handleVideoError(slot - 1)"
                  @timeupdate="syncSlotPlaybackClock(slot - 1)"
                  @loadedmetadata="syncSlotVideoDuration(slot - 1)"
                  @volumechange="onSlotVolumeChange(slot - 1)"
                />
                <TheaterCenterPlayOverlay
                  :show="Boolean(streamUrlForSlot(slot - 1))"
                  :paused="slotPaused[slot - 1]"
                  :host-ref="videoHostRefs[slot - 1]"
                  center-action-when-playing
                  :label="`播放 ${slotItem(slot - 1)?.avid || '此格影片'}`"
                  @play="playSlot(slot - 1)"
                  @pause="pauseSlot(slot - 1)"
                  @seek-back="seekSlotByDelta(slot - 1, -10)"
                  @seek-forward="seekSlotByDelta(slot - 1, 10)"
                  @center-click="focusSlot(slot - 1)"
                />
                <VideoTimestampMarkerBar
                  v-if="slotHasMarkerBar(slot - 1)"
                  :markers="slotNoteMarkers[slot - 1]"
                  hide-on-pointer-leave
                  :marker-bar-bottom="20"
                  :duration="slotVideoDuration[slot - 1]"
                  :current-time="slotVideoCurrentTime[slot - 1]"
                  :video-ref="videoRefs[slot - 1]"
                  :host-ref="videoHostRefs[slot - 1]"
                  @seek="(seconds) => seekSlotVideo(slot - 1, seconds)"
                />
                <ProgressScrubPreviewOverlay
                  v-if="streamUrlForSlot(slot - 1)"
                  :stream-url="streamUrlForSlot(slot - 1)"
                  :duration="slotVideoDuration[slot - 1]"
                  :video-ref="videoRefs[slot - 1]"
                  :host-ref="videoHostRefs[slot - 1]"
                />
              </div>
              <div
                v-if="!streamUrlForSlot(slot - 1)"
                class="pointer-events-none absolute inset-0 flex flex-col items-center justify-center gap-2 bg-primary/80 p-4 text-center"
              >
                <svg
                  class="h-8 w-8 text-text-muted"
                  fill="none"
                  stroke="currentColor"
                  viewBox="0 0 24 24"
                  aria-hidden="true"
                >
                  <path
                    stroke-linecap="round"
                    stroke-linejoin="round"
                    stroke-width="1.5"
                    d="M4 5h12v10H4V5zm3 2v6l5-3-5-3z"
                  />
                </svg>
                <p class="m-0 text-sm text-text-secondary">
                  滑鼠移入此格後，可從選單指定佇列中的影片
                </p>
              </div>
              <div
                v-if="slotItem(slot - 1)"
                class="quad-theater-cell-badge pointer-events-none absolute left-2 bottom-2 rounded-md bg-black/60 px-2 py-0.5 text-xs font-medium text-text-primary"
              >
                {{ slotItem(slot - 1).avid }}
                <span v-if="focusedSlot === slot - 1" class="text-accent-primary"> · 音效</span>
              </div>
            </div>
          </div>
        </div>

        <button
          v-if="!queueSidebarOpen"
          type="button"
          class="quad-queue-sidebar-tab absolute right-0 top-1/2 z-20 flex -translate-y-1/2 flex-col items-center gap-1 rounded-l-xl border border-r-0 border-white/10 bg-secondary px-2 py-3 text-text-primary shadow-lg transition-colors duration-200 hover:bg-opacity-80"
          aria-label="展開播放佇列"
          @click="toggleQueueSidebar"
        >
          <svg class="h-4 w-4 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path
              stroke-linecap="round"
              stroke-linejoin="round"
              stroke-width="2"
              d="M15 19l-7-7 7-7"
            />
          </svg>
          <span class="text-[10px] font-medium leading-tight text-text-muted">佇列</span>
          <span
            v-if="queue.count > 0"
            class="min-w-[1.1rem] rounded-full bg-accent-primary px-1 text-center text-[10px] font-semibold leading-4 text-white"
          >
            {{ queue.count > 99 ? '99+' : queue.count }}
          </span>
        </button>

        <div
          class="quad-queue-column flex min-h-0 w-full shrink-0 flex-col gap-3 lg:ml-3 lg:w-72"
          :class="{ 'quad-queue-sidebar--collapsed': !queueSidebarOpen }"
        >
          <aside
            class="quad-queue-sidebar flex min-h-0 w-full flex-1 flex-col overflow-hidden rounded-xl border border-[var(--border-color)] bg-[var(--bg-secondary)] shadow-md"
            :aria-hidden="!queueSidebarOpen"
          >
          <div class="flex items-start gap-2 border-b border-[var(--border-color)] p-3">
            <div class="min-w-0 flex-1">
              <p class="m-0 text-xs font-semibold uppercase tracking-wider text-text-muted">
                播放佇列
              </p>
              <p class="m-0 mt-1 text-xs text-text-muted">
                可播放 {{ queue.playableQueueCount }} 部 · 點項目指定到
                {{ slotLabels[assignTargetSlot] }}（先點該格上方選單列）
              </p>
            </div>
            <button
              type="button"
              class="shrink-0 rounded-lg border border-white/10 p-1.5 text-text-muted transition-colors duration-200 hover:bg-white/10 hover:text-text-primary"
              aria-label="收合播放佇列"
              title="向右收合"
              @click="toggleQueueSidebar"
            >
              <svg class="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path
                  stroke-linecap="round"
                  stroke-linejoin="round"
                  stroke-width="2"
                  d="M9 5l7 7-7 7"
                />
              </svg>
            </button>
          </div>
          <ol class="m-0 min-h-0 flex-1 list-none overflow-y-auto p-2">
            <li
              v-for="(item, index) in queue.items"
              :key="item.id"
              class="mb-1 rounded-lg border border-transparent p-2 transition-colors duration-200 hover:bg-secondary/80"
              :class="{ 'opacity-50': !item.hasVideo }"
            >
              <button
                type="button"
                class="w-full text-left"
                :disabled="!item.hasVideo"
                @click="
                  () => {
                    if (queue.setQuadSlot(assignTargetSlot, index)) {
                      toastStore.info(`已指定到${slotLabels[assignTargetSlot]}`)
                    }
                  }
                "
              >
                <span class="block text-xs font-medium text-accent-primary">{{ item.avid }}</span>
                <span class="block truncate text-sm text-text-secondary">{{ item.title }}</span>
              </button>
              <RouterLink
                :to="{ name: 'ResourceDetail', params: { avid: item.avid } }"
                class="mt-1 inline-block text-xs text-text-muted transition-colors duration-200 hover:text-accent-primary"
                @click="closeQuadTheater"
              >
                資源詳情
              </RouterLink>
            </li>
          </ol>
          </aside>
          <QuadVolumeMixer
            :open="volumePanelOpen"
            :master-volume="masterVolume"
            :slot-volumes="slotVolumes"
            :slot-labels="slotLabels"
            :slot-forced-mute="slotForcedMute"
            :all-sound-enabled="allSoundEnabled"
            @toggle-open="volumePanelOpen = !volumePanelOpen"
            @update-master="setMasterVolume"
            @update-slot="onMixerSlotVolume"
            @toggle-master="toggleMasterMute"
            @toggle-slot="toggleSlotMute"
            @enable-all="enableAllAudio"
          />
        </div>
      </div>
    </div>
  </Teleport>
</template>

<style>
body.theater-mode-open {
  overflow: hidden;
}

.quad-theater-video-host {
  min-height: 0;
  min-width: 0;
}

.quad-theater-video {
  display: block;
  min-height: 0;
  min-width: 0;
  object-fit: contain;
}

.quad-theater-switch {
  position: relative;
  display: inline-flex;
}

.quad-theater-switch-track {
  position: relative;
  display: block;
  width: 2.5rem;
  height: 1.35rem;
  border-radius: 9999px;
  background: var(--bg-white-8);
  border: 1px solid var(--border-white-10);
  transition:
    background 0.2s ease,
    border-color 0.2s ease;
}

.quad-theater-switch-track::after {
  content: '';
  position: absolute;
  top: 2px;
  left: 2px;
  width: 1rem;
  height: 1rem;
  border-radius: 9999px;
  background: var(--text-primary);
  transition: transform 0.2s ease;
}

.quad-theater-switch-input:checked + .quad-theater-switch-track {
  background: var(--accent-primary);
  border-color: var(--accent-primary);
}

.quad-theater-switch-input:checked + .quad-theater-switch-track::after {
  transform: translateX(1.15rem);
  background: var(--text-inverse);
}

.quad-theater-switch-input:focus-visible + .quad-theater-switch-track {
  outline: none;
  box-shadow: 0 0 0 3px color-mix(in srgb, var(--accent-primary) 14%, transparent);
}

.quad-theater-cell-bar,
.quad-theater-cell-badge {
  opacity: 0;
  pointer-events: none;
  transition: opacity 0.2s ease;
}

.quad-theater-cell:hover .quad-theater-cell-bar,
.quad-theater-cell:hover .quad-theater-cell-badge {
  opacity: 1;
  pointer-events: auto;
}

.quad-theater-cell-badge {
  pointer-events: none !important;
}

.quad-queue-column {
  transition:
    transform 0.28s ease,
    opacity 0.22s ease,
    margin 0.28s ease,
    width 0.28s ease,
    max-height 0.28s ease;
}

@media (min-width: 1024px) {
  .quad-queue-column.quad-queue-sidebar--collapsed {
    width: 0 !important;
    margin-left: 0 !important;
    opacity: 0;
    pointer-events: none;
    overflow: hidden;
    transform: translateX(calc(100% + 0.75rem));
  }
}

@media (max-width: 1023px) {
  .quad-queue-column.quad-queue-sidebar--collapsed {
    max-height: 0;
    opacity: 0;
    margin-top: 0;
    pointer-events: none;
    overflow: hidden;
  }
}
</style>

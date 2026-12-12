<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { RouterLink } from 'vue-router'
import { downloadApi, resourceApi } from '../../api/index.js'
import { usePlaybackProgress } from '../../composables/usePlaybackProgress.js'
import { shouldOfferResume } from '../../lib/playback-progress.js'
import { shouldReportMediaError } from '../../lib/media-error.js'
import {
  attachNoteRangePlaybackWatcher,
  filterValidNoteRanges,
  isVideoTimeWithinRandomSegmentStart,
  resolveTheaterSegmentRanges,
} from '../../lib/note-range-playback.js'
import {
  buildTheaterRandomSegmentPool,
  canUseTheaterRandomSegments,
  pickRandomTheaterSegment,
  theaterRandomSegmentEntriesMatch,
} from '../../lib/theater-random-segments.js'
import {
  cancelTheaterVideoLoad,
  isSameTheaterStreamUrl,
  prepareTheaterVideoStream,
  prepareTheaterVideoStreamAtTime,
  videoElementStreamUrl,
  waitForVideoFrame,
} from '../../lib/theater-stream-prepare.js'
import {
  extractNoteTimelineMarkers,
  formatSecondsToBracketTimestamp,
} from '../../lib/timestamps.js'
import { isKeyboardPlaybackToggle, keyboardSeekDelta } from '../../lib/video-seek.js'
import ConfirmDialog from '../ConfirmDialog.vue'
import SavedQueuePresetEditor from './SavedQueuePresetEditor.vue'
import DownloadedReelTheater from './DownloadedReelTheater.vue'
import TheaterCenterPlayOverlay from './TheaterCenterPlayOverlay.vue'
import VideoTimestampMarkerBar from '../VideoTimestampMarkerBar.vue'
import ProgressScrubPreviewOverlay from '../ProgressScrubPreviewOverlay.vue'
import {
  presetSegmentsToRangeMarkers,
  savedQueuePresetSummary,
  segmentFromDurationSeconds,
} from '../../lib/saved-playback-queues.js'
import { usePhoneLayout } from '../../composables/usePhoneLayout.js'
import { usePlaybackQueueStore } from '../../stores/playbackQueue.js'
import { useToastStore } from '../../stores/toast.js'
import { storeToRefs } from 'pinia'
import { useDesktopWindowStore } from '../../stores/desktopWindow.js'

const queue = usePlaybackQueueStore()
const phoneLayout = usePhoneLayout()
/** 電腦版第一次打開隨機播放後保持掛載，關閉時沿用精華播放器的預載狀態。 */
const randomReelMounted = ref(false)

watch(
  () => queue.randomPlayOpen,
  (open) => {
    if (open) randomReelMounted.value = true
  },
  { immediate: true }
)

const useDownloadedReel = computed(
  () =>
    queue.theaterOpen &&
    !queue.isQuadTheater &&
    !queue.isEditingSavedPreset &&
    (queue.randomPlayOpen || phoneLayout.value)
)
const preloadDownloadedReel = computed(
  () =>
    !queue.isQuadTheater &&
    !queue.isEditingSavedPreset &&
    (phoneLayout.value || randomReelMounted.value)
)
const { borderless: desktopBorderless } = storeToRefs(useDesktopWindowStore())
const toastStore = useToastStore()
const videoSlotARef = ref(null)
const videoSlotBRef = ref(null)
const activeVideoSlot = ref('a')
const preloadedStreamUrl = ref('')
const preloadedVideoSlot = ref('')
/** @type {import('../../lib/theater-random-segments.js').TheaterRandomSegmentEntry | null} */
const preloadedRandomSegmentEntry = ref(null)
/** @type {import('../../lib/theater-random-segments.js').TheaterRandomSegmentEntry | null} */
const lockedNextRandomSegmentEntry = ref(null)
const suppressTheaterSyncPlayback = ref(false)
const randomSegmentChainBusy = ref(false)
const videoHostRef = ref(null)
const loadToken = ref(0)
const videoDuration = ref(0)
const videoCurrentTime = ref(0)
const noteTimestampMarkers = ref([])
const segmentPlaybackActive = ref(false)
const randomSegmentSessionActive = ref(false)
/** @type {import('../../lib/theater-random-segments.js').TheaterRandomSegmentEntry | null} */
const lastRandomSegmentEntry = ref(null)
/** @type {import('../../lib/theater-random-segments.js').TheaterRandomSegmentEntry | null} */
const pendingRandomSegmentPlay = ref(null)
const queueNoteMarkersByAvid = ref(new Map())
const queueResourceMetaByAvid = ref(new Map())
const theaterVideoPaused = ref(true)
/** @type {(() => void) | null} */
let segmentPlaybackDetach = null
let playbackClockFrameId = null
let playbackClockFrameOwner = null
let randomStreamPrefetchPromise = null
let randomStreamPrefetchGeneration = 0

const showSavePresetDialog = ref(false)
const savePresetName = ref('')
const presetIdPendingDelete = ref('')
const showDeletePresetConfirm = ref(false)
const savedPresetsPanelOpen = ref(false)
const savedPresetsMenuRef = ref(null)
const showPresetEditor = ref(false)
const editingPresetId = ref('')

const streamUrl = computed(() =>
  queue.currentItem?.hasVideo ? downloadApi.getStreamUrl(queue.currentItem.avid) : ''
)

const currentAvid = computed(() => queue.currentItem?.avid || '')

const videoRef = computed(() =>
  activeVideoSlot.value === 'a' ? videoSlotARef.value : videoSlotBRef.value
)

const theaterVideoPreload = computed(() => (randomSegmentSessionActive.value ? 'auto' : 'metadata'))

const { saveProgress } = usePlaybackProgress(currentAvid, videoRef)

function normalizeAvidKey(avid) {
  return String(avid || '')
    .trim()
    .toUpperCase()
}

function inactiveVideoSlot() {
  return activeVideoSlot.value === 'a' ? 'b' : 'a'
}

function videoElementForSlot(slot) {
  return slot === 'a' ? videoSlotARef.value : videoSlotBRef.value
}

function bindVideoSlotRef(slot, el) {
  if (slot === 'a') videoSlotARef.value = el
  else videoSlotBRef.value = el
}

function isVideoSlotActive(slot) {
  return activeVideoSlot.value === slot
}

function pauseAllTheaterVideos() {
  videoSlotARef.value?.pause()
  videoSlotBRef.value?.pause()
}

function onKeydown(event) {
  if (!queue.theaterOpen || queue.isQuadTheater) return
  if (event.key === 'Escape') {
    queue.closeTheater()
    return
  }
  if (useDownloadedReel.value) return
  if (isKeyboardPlaybackToggle(event)) {
    event.preventDefault()
    const video = videoRef.value
    if (video?.paused) void playTheaterFromCenter()
    else video?.pause()
    return
  }
  const delta = keyboardSeekDelta(event)
  if (!delta) return
  event.preventDefault()
  seekTheaterByDelta(delta)
}

function enterQuadTheater() {
  if (!queue.switchToQuadTheater()) {
    toastStore.warning('佇列中沒有可播放的已下載項目，或正在編輯收藏區段')
  }
}

onMounted(() => {
  document.addEventListener('keydown', onKeydown)
  queue.refreshSavedQueuePresets()
})

function openSavePresetDialog() {
  savePresetName.value = ''
  showSavePresetDialog.value = true
}

function confirmSavePreset() {
  const name = savePresetName.value.trim()
  if (!name) {
    toastStore.warning('請輸入名稱')
    return
  }
  if (!queue.hasItems) {
    toastStore.warning('佇列是空的')
    return
  }
  const preset = queue.saveCurrentQueueAsPreset(name)
  if (!preset) {
    toastStore.error('無法儲存')
    return
  }
  showSavePresetDialog.value = false
  toastStore.success(`已收藏佇列「${preset.name}」`)
}

function loadSavedPreset(presetId) {
  if (!queue.loadSavedQueuePreset(presetId)) {
    toastStore.error('找不到此收藏')
    queue.refreshSavedQueuePresets()
    return
  }
  toastStore.success('已載入收藏的佇列')
  savedPresetsPanelOpen.value = false
  void syncPlayback()
}

function toggleSavedPresetsPanel() {
  savedPresetsPanelOpen.value = !savedPresetsPanelOpen.value
}

function onDocumentPointerDownForPresets(event) {
  if (!savedPresetsPanelOpen.value) return
  const root = savedPresetsMenuRef.value
  if (root && !root.contains(event.target)) {
    savedPresetsPanelOpen.value = false
  }
}

function requestDeletePreset(presetId) {
  presetIdPendingDelete.value = presetId
  showDeletePresetConfirm.value = true
}

function confirmDeletePreset() {
  const id = presetIdPendingDelete.value
  if (id && queue.deleteSavedQueuePreset(id)) {
    toastStore.info('已刪除收藏')
  }
  presetIdPendingDelete.value = ''
  showDeletePresetConfirm.value = false
}

function presetSettingsLabel(preset) {
  return savedQueuePresetSummary(preset)
}

function startPresetWatchEdit(presetId) {
  if (!queue.startEditingSavedPreset(presetId)) {
    toastStore.error('找不到此收藏')
    queue.refreshSavedQueuePresets()
    return
  }
  savedPresetsPanelOpen.value = false
  toastStore.info('邊看邊按「區段起點／區段終點」加入此收藏的專用區段')
  void syncPlayback()
}

function openPresetEditor(presetId) {
  editingPresetId.value = presetId
  showPresetEditor.value = true
  savedPresetsPanelOpen.value = false
}

function readTheaterVideoSeconds() {
  const video = videoRef.value
  if (!video || !Number.isFinite(video.currentTime)) return null
  return Math.max(0, video.currentTime)
}

function refreshPresetEditMarkers() {
  const draftItem = queue.presetEditDraft?.items?.[queue.currentIndex]
  if (draftItem?.segments?.length) {
    noteTimestampMarkers.value = presetSegmentsToRangeMarkers(draftItem.segments)
  }
}

function onAdjustPresetRange({ segmentIndex, startSeconds, endSeconds }) {
  if (!queue.isEditingSavedPreset || !Number.isInteger(segmentIndex)) return
  const ok = queue.updateSegmentInPresetEditDraft(queue.currentIndex, segmentIndex, {
    startSeconds,
    endSeconds,
  })
  if (ok) refreshPresetEditMarkers()
}

function onAdjustPresetPendingStart(seconds) {
  if (!queue.isEditingSavedPreset || !Number.isFinite(seconds)) return
  queue.presetEditPendingRangeStart = seconds
}

function presetEditMarkRangeStart() {
  const seconds = readTheaterVideoSeconds()
  if (seconds == null) {
    toastStore.error('無法讀取播放時間')
    return
  }
  queue.presetEditPendingRangeStart = seconds
  const label = formatSecondsToBracketTimestamp(seconds).replace(/^\[|\]$/g, '')
  toastStore.info(`已標記區段起點 ${label}，請在結束位置按「區段終點」`)
}

function presetEditMarkRangeEnd() {
  if (queue.presetEditPendingRangeStart == null) {
    toastStore.warning('請先按「區段起點」')
    return
  }
  const endSeconds = readTheaterVideoSeconds()
  if (endSeconds == null) {
    toastStore.error('無法讀取播放時間')
    return
  }
  const startSeconds = queue.presetEditPendingRangeStart
  queue.presetEditPendingRangeStart = null
  const ok = queue.addSegmentToPresetEditDraft(queue.currentIndex, {
    startSeconds,
    endSeconds,
  })
  if (!ok) {
    toastStore.warning('區段時間無效')
    return
  }
  refreshPresetEditMarkers()
  toastStore.success('已加入此收藏佇列的專用區段')
}

function presetEditCancelPendingStart() {
  queue.presetEditPendingRangeStart = null
  toastStore.info('已取消區段起點')
}

const presetEditDurationSeconds = ref('')

function presetEditAddDurationSegment() {
  const span = Number(String(presetEditDurationSeconds.value).trim())
  if (!Number.isFinite(span) || span <= 0) {
    toastStore.warning('請輸入大於 0 的持續秒數')
    return
  }
  const pendingStart = queue.presetEditPendingRangeStart
  const startSeconds = pendingStart != null ? pendingStart : readTheaterVideoSeconds()
  if (startSeconds == null) {
    toastStore.error('無法讀取播放時間')
    return
  }
  const segment = segmentFromDurationSeconds(startSeconds, span, videoRef.value?.duration)
  if (!segment) {
    toastStore.warning('區段時間無效，請確認還沒到片尾')
    return
  }
  const ok = queue.addSegmentToPresetEditDraft(queue.currentIndex, segment)
  if (!ok) {
    toastStore.warning('區段時間無效')
    return
  }
  queue.presetEditPendingRangeStart = null
  refreshPresetEditMarkers()
  toastStore.success(`已加入區段 ${segment.display}`)
}

function commitPresetEditFromTheater() {
  const saved = queue.commitPresetEditDraft()
  if (!saved) {
    toastStore.error('儲存失敗')
    return
  }
  queue.refreshSavedQueuePresets()
  toastStore.success(`已儲存收藏佇列「${saved.name}」`)
  refreshPresetEditMarkers()
}

function cancelPresetEditFromTheater() {
  const presetId = queue.editingSavedPresetId
  queue.cancelPresetEditDraft()
  if (presetId) queue.loadSavedQueuePreset(presetId)
  toastStore.info('已取消編輯（未儲存的區段變更已捨棄）')
  void syncPlayback()
}

function onPresetEditorSaved() {
  queue.refreshSavedQueuePresets()
  refreshPresetEditMarkers()
}

const theaterPlaybackClock = computed(() => {
  if (!videoCurrentTime.value) return ''
  return formatSecondsToBracketTimestamp(videoCurrentTime.value).replace(/^\[|\]$/g, '')
})

const presetEditPendingStartLabel = computed(() => {
  if (queue.presetEditPendingRangeStart == null) return ''
  return formatSecondsToBracketTimestamp(queue.presetEditPendingRangeStart).replace(/^\[|\]$/g, '')
})

const presetEditCurrentSegmentCount = computed(() => {
  const draftItem = queue.presetEditDraft?.items?.[queue.currentIndex]
  return draftItem?.segments?.length || 0
})

const presetEditPendingRangeForBar = computed(() => {
  if (!queue.isEditingSavedPreset || queue.presetEditPendingRangeStart == null) return null
  return {
    startSeconds: queue.presetEditPendingRangeStart,
    colorIndex: presetEditCurrentSegmentCount.value,
  }
})

const deletePresetMessage = computed(() => {
  const preset = queue.savedQueuePresets.find((item) => item.id === presetIdPendingDelete.value)
  return preset ? `確定刪除收藏佇列「${preset.name}」？` : '確定刪除此收藏佇列？'
})

watch(savedPresetsPanelOpen, (open) => {
  if (open) {
    document.addEventListener('pointerdown', onDocumentPointerDownForPresets)
  } else {
    document.removeEventListener('pointerdown', onDocumentPointerDownForPresets)
  }
})

onBeforeUnmount(() => {
  document.removeEventListener('keydown', onKeydown)
  document.removeEventListener('pointerdown', onDocumentPointerDownForPresets)
  document.body.classList.remove('theater-mode-open')
  stopPlaybackClockFrames()
  clearSegmentPlayback()
  loadToken.value += 1
  resetRandomSegmentSession()
  cancelTheaterVideoLoad(videoSlotARef.value)
  cancelTheaterVideoLoad(videoSlotBRef.value)
})

watch(
  () => queue.theaterOpen && !queue.isQuadTheater,
  (open) => {
    document.body.classList.toggle('theater-mode-open', open)
    if (open) {
      if (useDownloadedReel.value) return
      if (!queue.hasItems && queue.savedQueuePresets.length) {
        savedPresetsPanelOpen.value = true
      }
      void syncPlayback()
    } else {
      loadToken.value += 1
      stopPlaybackClockFrames()
      clearSegmentPlayback()
      cancelTheaterVideoLoad(videoSlotARef.value)
      cancelTheaterVideoLoad(videoSlotBRef.value)
      savedPresetsPanelOpen.value = false
      resetRandomSegmentSession()
      queueNoteMarkersByAvid.value = new Map()
      queueResourceMetaByAvid.value = new Map()
      activeVideoSlot.value = 'a'
      preloadedStreamUrl.value = ''
      preloadedVideoSlot.value = ''
      preloadedRandomSegmentEntry.value = null
    }
  }
)

watch(useDownloadedReel, (reel, wasReel) => {
  if (!queue.theaterOpen || queue.isQuadTheater || reel || !wasReel) return
  void syncPlayback()
})

watch(
  () => [queue.currentIndex, queue.currentItem?.id, queue.theaterOpen],
  () => {
    if (suppressTheaterSyncPlayback.value) return
    if (queue.theaterOpen) void syncPlayback()
  }
)

watch(
  () => queue.playSegmentsOnly,
  () => {
    if (queue.theaterOpen) void syncPlayback()
  }
)

watch(
  () => queue.randomSegmentPlayback,
  (enabled) => {
    if (!enabled) {
      randomSegmentSessionActive.value = false
      pendingRandomSegmentPlay.value = null
    }
    if (queue.theaterOpen) void syncPlayback()
  }
)

function resetRandomSegmentSession() {
  randomStreamPrefetchGeneration += 1
  randomSegmentSessionActive.value = false
  lastRandomSegmentEntry.value = null
  pendingRandomSegmentPlay.value = null
  preloadedStreamUrl.value = ''
  preloadedVideoSlot.value = ''
  preloadedRandomSegmentEntry.value = null
  lockedNextRandomSegmentEntry.value = null
  randomSegmentChainBusy.value = false
}

function cacheNoteMarkersForAvid(avid, markers) {
  const key = normalizeAvidKey(avid)
  if (!key) return
  const next = new Map(queueNoteMarkersByAvid.value)
  next.set(key, markers)
  queueNoteMarkersByAvid.value = next
}

function storeResourceMeta(avid, meta) {
  const key = normalizeAvidKey(avid)
  if (!key || !meta) return
  const nextMeta = new Map(queueResourceMetaByAvid.value)
  nextMeta.set(key, meta)
  queueResourceMetaByAvid.value = nextMeta
  cacheNoteMarkersForAvid(key, extractNoteTimelineMarkers(meta?.user_note || ''))
}

async function ensureResourceMetaCached(avid) {
  const key = normalizeAvidKey(avid)
  if (!key) return null
  const cached = queueResourceMetaByAvid.value.get(key)
  if (cached) return cached
  try {
    const resp = await resourceApi.getMetadata(key, true)
    storeResourceMeta(key, resp.data)
    return resp.data
  } catch {
    return null
  }
}

async function prefetchRandomQueueMetadata() {
  await Promise.all(
    queue.items.filter((item) => item?.hasVideo).map((item) => ensureResourceMetaCached(item.avid))
  )
}

async function ensureTheaterStreamReady(url, token, options = {}) {
  const preferPreloaded = Boolean(options.preferPreloaded)
  if (
    preferPreloaded &&
    preloadedStreamUrl.value &&
    preloadedStreamUrl.value === url &&
    preloadedVideoSlot.value &&
    preloadedVideoSlot.value !== activeVideoSlot.value
  ) {
    videoRef.value?.pause()
    activeVideoSlot.value = preloadedVideoSlot.value
    preloadedStreamUrl.value = ''
    preloadedVideoSlot.value = ''
    preloadedRandomSegmentEntry.value = null
    await nextTick()
    if (token !== loadToken.value) return null
    return videoRef.value
  }

  const active = videoRef.value
  if (active && isSameTheaterStreamUrl(active, url) && active.readyState >= 1) {
    return active
  }

  const inactiveSlot = inactiveVideoSlot()
  const inactive = videoElementForSlot(inactiveSlot)
  if (!inactive) return active

  try {
    await prepareTheaterVideoStream(inactive, url)
  } catch {
    return active
  }
  if (token !== loadToken.value) return null

  active?.pause()
  activeVideoSlot.value = inactiveSlot
  preloadedStreamUrl.value = ''
  preloadedVideoSlot.value = ''
  preloadedRandomSegmentEntry.value = null
  await nextTick()
  if (token !== loadToken.value) return null
  return videoRef.value
}

function buildRandomSegmentPoolSync() {
  return buildTheaterRandomSegmentPool(
    queue.items,
    queueNoteMarkersByAvid.value,
    queue.playSegmentsOnly
  )
}

function applyTheaterMetaForCurrentItemFromCache() {
  const avid = queue.currentItem?.avid
  if (!avid) return
  const meta = queueResourceMetaByAvid.value.get(normalizeAvidKey(avid))
  if (meta) applyTheaterResourceMeta(meta)
}

function isPreloadReadyForEntry(entry) {
  if (!entry || !preloadedRandomSegmentEntry.value || !preloadedStreamUrl.value) return false
  if (!preloadedVideoSlot.value || preloadedVideoSlot.value === activeVideoSlot.value) return false
  if (!theaterRandomSegmentEntriesMatch(preloadedRandomSegmentEntry.value, entry)) return false
  const item = queue.items[entry.queueIndex]
  if (!item?.hasVideo) return false
  return preloadedStreamUrl.value === downloadApi.getStreamUrl(item.avid)
}

async function transitionToPreloadedRandomSegment(entry, token) {
  if (!isPreloadReadyForEntry(entry)) return false

  const slot = preloadedVideoSlot.value
  const preloadedVideo = videoElementForSlot(slot)
  if (!preloadedVideo) return false
  return activatePreparedRandomSegment(entry, token, slot, preloadedVideo)
}

async function activatePreparedRandomSegment(entry, token, slot, preparedVideo) {
  if (!isVideoTimeWithinRandomSegmentStart(preparedVideo, entry.marker)) return false

  const previousVideo = videoRef.value
  const wasMuted = preparedVideo.muted
  preparedVideo.muted = true
  try {
    await preparedVideo.play()
    await waitForVideoFrame(preparedVideo)
  } catch {
    preparedVideo.pause()
    preparedVideo.muted = wasMuted
    return false
  }

  if (token !== loadToken.value) {
    preparedVideo.pause()
    preparedVideo.muted = wasMuted
    return false
  }

  suppressTheaterSyncPlayback.value = true
  try {
    pendingRandomSegmentPlay.value = null
    lastRandomSegmentEntry.value = entry

    startSingleRandomSegmentPlayback(preparedVideo, entry.marker, loadToken.value, {
      deferPrefetch: true,
      skipInitialSeekIfNearStart: true,
    })

    activeVideoSlot.value = slot
    preloadedStreamUrl.value = ''
    preloadedVideoSlot.value = ''
    preloadedRandomSegmentEntry.value = null
    lockedNextRandomSegmentEntry.value = null

    if (queue.currentIndex !== entry.queueIndex) {
      queue.playAt(entry.queueIndex)
    }

    applyTheaterMetaForCurrentItemFromCache()
    syncTheaterVideoDuration()
    syncTheaterPlaybackClock()

    await nextTick()
    previousVideo?.pause()
    preparedVideo.muted = wasMuted
    void prefetchNextRandomStream()
    return true
  } finally {
    preparedVideo.muted = wasMuted
    await nextTick()
    suppressTheaterSyncPlayback.value = false
  }
}

async function runRandomStreamPrefetch(generation) {
  let pool = buildRandomSegmentPoolSync()
  if (!canUseTheaterRandomSegments(pool)) {
    pool = await buildRandomSegmentPool()
  }
  if (!canUseTheaterRandomSegments(pool)) return false

  const candidate = pickRandomTheaterSegment(pool, lastRandomSegmentEntry.value)
  if (!candidate) return false
  const item = queue.items[candidate.queueIndex]
  if (!item?.hasVideo) return false
  const candidateAvid = item.avid
  const url = downloadApi.getStreamUrl(candidateAvid)
  const slot = inactiveVideoSlot()
  const video = videoElementForSlot(slot)
  if (!video) return false

  try {
    const start = Math.max(0, Number(candidate.marker.startSeconds) || 0)
    await prepareTheaterVideoStreamAtTime(video, url, start)
  } catch {
    return false
  }

  const currentItem = queue.items[candidate.queueIndex]
  const stillValid =
    generation === randomStreamPrefetchGeneration &&
    randomSegmentSessionActive.value &&
    queue.randomSegmentPlayback &&
    inactiveVideoSlot() === slot &&
    currentItem?.avid === candidateAvid &&
    isSameTheaterStreamUrl(video, url) &&
    isVideoTimeWithinRandomSegmentStart(video, candidate.marker)

  if (!stillValid) return false

  preloadedVideoSlot.value = slot
  preloadedStreamUrl.value = url
  preloadedRandomSegmentEntry.value = candidate
  lockedNextRandomSegmentEntry.value = candidate
  return true
}

function prefetchNextRandomStream() {
  if (!randomSegmentSessionActive.value || !queue.randomSegmentPlayback) {
    return Promise.resolve(false)
  }
  if (randomStreamPrefetchPromise) return randomStreamPrefetchPromise

  const generation = ++randomStreamPrefetchGeneration
  preloadedStreamUrl.value = ''
  preloadedVideoSlot.value = ''
  preloadedRandomSegmentEntry.value = null
  lockedNextRandomSegmentEntry.value = null

  const task = runRandomStreamPrefetch(generation).finally(() => {
    if (randomStreamPrefetchPromise === task) {
      randomStreamPrefetchPromise = null
    }
  })
  randomStreamPrefetchPromise = task
  return task
}

async function waitForRandomStreamPrefetch() {
  const pending = randomStreamPrefetchPromise
  if (!pending) return
  try {
    await pending
  } catch {
    if (randomStreamPrefetchPromise === pending) {
      preloadedStreamUrl.value = ''
      preloadedVideoSlot.value = ''
      preloadedRandomSegmentEntry.value = null
      lockedNextRandomSegmentEntry.value = null
    }
  }
}

function applyTheaterResourceMeta(meta) {
  if (!meta) return
  const noteMarkers = extractNoteTimelineMarkers(meta?.user_note || '')
  const draftItem = queue.presetEditDraft?.items?.[queue.currentIndex]
  if (queue.isEditingSavedPreset) {
    const draftRanges = draftItem?.segments?.length
      ? presetSegmentsToRangeMarkers(draftItem.segments)
      : []
    const noteRanges = noteMarkers.filter((m) => m.kind === 'range')
    noteTimestampMarkers.value = draftRanges.length ? draftRanges : noteRanges
  } else {
    noteTimestampMarkers.value = noteMarkers
  }

  const presetSegments =
    !queue.isEditingSavedPreset && queue.currentItem?.presetSegments?.length
      ? queue.currentItem.presetSegments
      : null
  if (presetSegments?.length) {
    noteTimestampMarkers.value = presetSegmentsToRangeMarkers(presetSegments)
  }

  const metaDur = Number(meta?.duration)
  const liveDur = Number(videoRef.value?.duration)
  if (Number.isFinite(liveDur) && liveDur > 0) {
    videoDuration.value = liveDur
  } else if (Number.isFinite(metaDur) && metaDur > 0) {
    videoDuration.value = metaDur
  }
}

function shouldSkipTheaterResume(deferredSegmentRanges) {
  return (
    randomSegmentSessionActive.value ||
    Boolean(pendingRandomSegmentPlay.value) ||
    Boolean(deferredSegmentRanges)
  )
}

async function buildRandomSegmentPool() {
  const items = queue.items
  await Promise.all(
    items.map(async (item) => {
      if (!item?.hasVideo) return
      if (item.presetSegments?.length) return
      if (!queue.playSegmentsOnly) return
      await ensureResourceMetaCached(item.avid)
    })
  )
  return buildTheaterRandomSegmentPool(items, queueNoteMarkersByAvid.value, queue.playSegmentsOnly)
}

function clearSegmentPlayback() {
  segmentPlaybackDetach?.()
  segmentPlaybackDetach = null
  segmentPlaybackActive.value = false
}

function ensurePlayableCurrent() {
  if (!queue.items.length) return false
  let steps = 0
  while (steps < queue.items.length) {
    if (queue.currentItem?.hasVideo) return true
    if (!queue.skipOnFailure) {
      toastStore.warning(`${queue.currentItem?.avid || '此項目'} 尚未下載，無法播放`)
      return false
    }
    if (!queue.advanceNext('skip')) {
      toastStore.info('佇列中沒有可播放的已下載項目')
      return false
    }
    steps += 1
  }
  return false
}

function attachSegmentPlaybackWatcher(video, ranges, token, onAllRangesFinished, options = {}) {
  clearSegmentPlayback()
  segmentPlaybackActive.value = true

  const begin = () => {
    if (token !== loadToken.value) return
    segmentPlaybackDetach = attachNoteRangePlaybackWatcher(
      video,
      ranges,
      {
        onEmpty: () => {
          clearSegmentPlayback()
        },
        onSegmentNearEnd: options.onSegmentNearEnd,
        onAllRangesFinished: () => {
          clearSegmentPlayback()
          if (options.randomSegmentChain) {
            onAllRangesFinished()
            return
          }
          if (token !== loadToken.value) return
          onAllRangesFinished()
        },
      },
      {
        skipInitialSeekIfNearStart: options.skipInitialSeekIfNearStart,
      }
    )
  }

  if (video.readyState >= 1) begin()
  else video.addEventListener('loadedmetadata', begin, { once: true })
}

function startSegmentOnlyPlayback(video, ranges, token) {
  attachSegmentPlaybackWatcher(video, ranges, token, () => {
    if (queue.advanceNext('ended')) {
      toastStore.info(`下一部：${queue.currentItem?.avid || ''}`, 2500)
    } else {
      toastStore.success('佇列已播放完畢')
    }
  })
}

function startSingleRandomSegmentPlayback(video, marker, token, playbackOptions = {}) {
  theaterVideoPaused.value = false
  attachSegmentPlaybackWatcher(
    video,
    [marker],
    token,
    () => {
      void continueRandomSegmentPlayback()
    },
    {
      onSegmentNearEnd: () => {
        void prefetchNextRandomStream()
      },
      skipInitialSeekIfNearStart: playbackOptions.skipInitialSeekIfNearStart,
      randomSegmentChain: true,
    }
  )
  if (!playbackOptions.deferPrefetch) {
    void prefetchNextRandomStream()
  }
}

async function continueRandomSegmentPlayback() {
  if (!randomSegmentSessionActive.value || !queue.randomSegmentPlayback) return
  if (randomSegmentChainBusy.value) return
  randomSegmentChainBusy.value = true

  try {
    await waitForRandomStreamPrefetch()

    let pool = buildRandomSegmentPoolSync()
    if (!canUseTheaterRandomSegments(pool)) {
      pool = await buildRandomSegmentPool()
    }
    if (!canUseTheaterRandomSegments(pool)) {
      resetRandomSegmentSession()
      toastStore.info('可隨機播放的區段不足，已停止隨機')
      return
    }

    let next = lockedNextRandomSegmentEntry.value
    lockedNextRandomSegmentEntry.value = null
    if (!next) {
      next = pickRandomTheaterSegment(pool, lastRandomSegmentEntry.value)
    }

    if (!next) return
    await beginRandomSegmentPlayback(next, loadToken.value)
    await nextTick()
  } finally {
    await nextTick()
    randomSegmentChainBusy.value = false
  }
}

async function beginRandomSegmentPlayback(entry, token) {
  if (isPreloadReadyForEntry(entry)) {
    if (await transitionToPreloadedRandomSegment(entry, token)) {
      return
    }
  }

  lastRandomSegmentEntry.value = entry
  pendingRandomSegmentPlay.value = null

  if (queue.currentIndex !== entry.queueIndex) {
    const item = queue.items[entry.queueIndex]
    try {
      if (!item?.hasVideo) return
      const url = downloadApi.getStreamUrl(item.avid)
      const slot = inactiveVideoSlot()
      const video = videoElementForSlot(slot)
      if (!video) return
      const start = Math.max(0, Number(entry.marker.startSeconds) || 0)
      await prepareTheaterVideoStreamAtTime(video, url, start)
      if (token !== loadToken.value) return
      await activatePreparedRandomSegment(entry, token, slot, video)
    } catch {
      toastStore.warning(`${item?.avid || '影片'} 無法準備下一個隨機區段`)
    }
    return
  }

  await nextTick()
  const video = videoRef.value
  if (!video) return
  startSingleRandomSegmentPlayback(video, entry.marker, loadToken.value, {
    skipInitialSeekIfNearStart: isVideoTimeWithinRandomSegmentStart(video, entry.marker),
  })
}

/** 使用者按中央播放後才啟動的區段連播（進劇院／換片時不自動播） */
function resolveSegmentRangesForPlayback(noteMarkersForFilter) {
  if (queue.isEditingSavedPreset) return null
  return resolveTheaterSegmentRanges({
    presetSegments: queue.currentItem?.presetSegments,
    playSegmentsOnly: queue.playSegmentsOnly,
    noteMarkers: noteMarkersForFilter ?? noteTimestampMarkers.value,
  })
}

async function syncPlayback() {
  if (useDownloadedReel.value) return
  if (randomSegmentChainBusy.value) return
  const token = ++loadToken.value
  if (!queue.theaterOpen) return
  stopPlaybackClockFrames()
  clearSegmentPlayback()
  if (!ensurePlayableCurrent()) return

  await nextTick()
  if (token !== loadToken.value) return

  const url = streamUrl.value
  if (!url) return

  const preferPreloaded =
    randomSegmentSessionActive.value &&
    !queue.isEditingSavedPreset &&
    Boolean(pendingRandomSegmentPlay.value)

  const video = await ensureTheaterStreamReady(url, token, { preferPreloaded })
  if (token !== loadToken.value || !video) return

  if (queue.currentItem?.avid) {
    const key = normalizeAvidKey(queue.currentItem.avid)
    let meta = queueResourceMetaByAvid.value.get(key) || null
    if (!meta) {
      try {
        const resp = await resourceApi.getMetadata(queue.currentItem.avid, true)
        if (token !== loadToken.value) return
        meta = resp.data
        storeResourceMeta(queue.currentItem.avid, meta)
      } catch {
        meta = null
      }
    }

    if (meta) {
      applyTheaterResourceMeta(meta)
      const noteMarkers = extractNoteTimelineMarkers(meta?.user_note || '')
      const deferredSegmentRanges = resolveSegmentRangesForPlayback(noteMarkers)
      const position = Number(meta?.playback_position_seconds || 0)
      if (
        !shouldSkipTheaterResume(deferredSegmentRanges) &&
        shouldOfferResume(position, meta?.duration)
      ) {
        const applyResume = () => {
          video.currentTime = position
        }
        if (video.readyState >= 1) applyResume()
        else video.addEventListener('loadedmetadata', applyResume, { once: true })
      }
    }
  }
  if (token !== loadToken.value) return

  const pendingRandom = pendingRandomSegmentPlay.value
  if (
    pendingRandom &&
    pendingRandom.queueIndex === queue.currentIndex &&
    randomSegmentSessionActive.value
  ) {
    pendingRandomSegmentPlay.value = null
    await nextTick()
    if (token !== loadToken.value) return
    const videoReady = videoRef.value
    if (videoReady) {
      startSingleRandomSegmentPlayback(videoReady, pendingRandom.marker, token, {
        skipInitialSeekIfNearStart:
          isPreloadReadyForEntry(pendingRandom) &&
          isVideoTimeWithinRandomSegmentStart(videoReady, pendingRandom.marker),
      })
      return
    }
  }

  video.pause()
  theaterVideoPaused.value = true
}

async function playTheaterFromCenter() {
  const video = videoRef.value
  if (!video || !streamUrl.value) return
  const token = loadToken.value

  if (queue.randomSegmentPlayback && !queue.isEditingSavedPreset) {
    const pool = await buildRandomSegmentPool()
    if (canUseTheaterRandomSegments(pool)) {
      randomSegmentSessionActive.value = true
      await prefetchRandomQueueMetadata()
      const entry = pickRandomTheaterSegment(pool, lastRandomSegmentEntry.value)
      if (entry) {
        await beginRandomSegmentPlayback(entry, token)
        return
      }
    } else if (pool.length > 0) {
      toastStore.info('隨機區間需佇列中至少 3 個區段')
    }
  } else {
    randomSegmentSessionActive.value = false
  }

  const ranges = resolveSegmentRangesForPlayback()
  if (ranges?.length) {
    startSegmentOnlyPlayback(video, ranges, token)
    return
  }
  try {
    theaterVideoPaused.value = false
    await video.play()
  } catch {
    toastStore.warning(`${queue.currentItem?.avid || '影片'} 無法播放，請再試一次`)
  }
}

function seekTheaterByDelta(deltaSeconds) {
  const video = videoRef.value
  if (!video) return
  const duration = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : null
  let next = video.currentTime + Number(deltaSeconds)
  if (duration != null) next = Math.min(Math.max(0, next), duration)
  else next = Math.max(0, next)
  video.currentTime = next
  syncTheaterPlaybackClock()
}

function handleEnded(event) {
  if (event?.target && event.target !== videoRef.value) return
  stopPlaybackClockFrames()
  syncTheaterPlaybackClock()
  if (segmentPlaybackActive.value) return
  if (randomSegmentSessionActive.value && queue.randomSegmentPlayback) return
  if (queue.advanceNext('ended')) {
    toastStore.info(`下一部：${queue.currentItem?.avid || ''}`, 2500)
    return
  }
  toastStore.success('佇列已播放完畢')
}

function handleVideoError(event) {
  const target = event?.target
  if (!shouldReportMediaError(target)) return
  if (target instanceof HTMLVideoElement && target !== videoRef.value) {
    const failedUrl = videoElementStreamUrl(target)
    if (failedUrl && failedUrl === preloadedStreamUrl.value) {
      preloadedStreamUrl.value = ''
      preloadedVideoSlot.value = ''
      preloadedRandomSegmentEntry.value = null
    }
    return
  }
  toastStore.error(`${queue.currentItem?.avid || '影片'} 無法播放`)
  if (queue.advanceNext('error')) {
    toastStore.info(`已跳過，播放 ${queue.currentItem?.avid || ''}`, 3000)
  }
}

function playRow(index) {
  queue.playAt(index)
}

function removeRow(index) {
  queue.removeAt(index)
}

function handleClose() {
  stopPlaybackClockFrames()
  clearSegmentPlayback()
  void saveProgress()
  pauseAllTheaterVideos()
  queue.closeTheater()
}

function syncTheaterPlaybackClock() {
  const video = videoRef.value
  if (!video || !Number.isFinite(video.currentTime)) {
    videoCurrentTime.value = 0
    return
  }
  videoCurrentTime.value = video.currentTime
}

function stopPlaybackClockFrames() {
  if (playbackClockFrameId == null) return
  if (playbackClockFrameOwner?.cancelVideoFrameCallback) {
    playbackClockFrameOwner.cancelVideoFrameCallback(playbackClockFrameId)
  } else {
    cancelAnimationFrame(playbackClockFrameId)
  }
  playbackClockFrameId = null
  playbackClockFrameOwner = null
}

function schedulePlaybackClockFrame() {
  const video = videoRef.value
  if (!video || video.paused || video.ended || playbackClockFrameId != null) return

  const update = (_now, metadata) => {
    playbackClockFrameId = null
    playbackClockFrameOwner = null
    if (video !== videoRef.value) return
    const mediaTime = Number(metadata?.mediaTime)
    videoCurrentTime.value = Number.isFinite(mediaTime) ? mediaTime : video.currentTime
    schedulePlaybackClockFrame()
  }

  if (typeof video.requestVideoFrameCallback === 'function') {
    playbackClockFrameOwner = video
    playbackClockFrameId = video.requestVideoFrameCallback(update)
  } else {
    playbackClockFrameId = requestAnimationFrame(update)
  }
}

function handleTheaterPlay() {
  theaterVideoPaused.value = false
  syncTheaterPlaybackClock()
  schedulePlaybackClockFrame()
}

function handleTheaterPause() {
  theaterVideoPaused.value = true
  stopPlaybackClockFrames()
  syncTheaterPlaybackClock()
}

function syncTheaterVideoDuration() {
  const video = videoRef.value
  if (video && Number.isFinite(video.duration) && video.duration > 0) {
    videoDuration.value = video.duration
  }
}

async function seekTheaterVideo(seconds) {
  const video = videoRef.value
  if (!video) return
  video.currentTime = Math.max(0, Number(seconds) || 0)
  try {
    await video.play()
  } catch {
    /* ignore */
  }
}
</script>

<template>
  <Teleport to="body">
    <DownloadedReelTheater v-if="preloadDownloadedReel" :open="useDownloadedReel" />
    <div
      v-if="queue.theaterOpen && !queue.isQuadTheater && !useDownloadedReel"
      class="theater-overlay fixed inset-0 z-[100] flex flex-col bg-primary/95 backdrop-blur-md"
      role="dialog"
      aria-modal="true"
      aria-label="劇院播放模式"
    >
      <header
        class="relative z-50 flex shrink-0 items-center justify-between gap-4 border-b border-white/10 bg-primary px-4 py-3 md:px-6"
        :class="{ 'desktop-window-drag': desktopBorderless }"
      >
        <div class="min-w-0">
          <p class="m-0 text-xs uppercase tracking-wider text-text-muted">播放佇列</p>
          <h2 class="m-0 truncate text-lg font-semibold text-text-primary">
            {{ queue.currentItem?.title || queue.currentItem?.avid || '—' }}
          </h2>
        </div>
        <div class="flex items-center gap-2 shrink-0">
          <RouterLink
            v-if="queue.currentItem"
            :to="{ name: 'ResourceDetail', params: { avid: queue.currentItem.avid } }"
            class="hidden sm:inline-flex items-center gap-1 rounded-lg border border-white/10 bg-secondary px-3 py-2 text-sm text-text-primary transition-colors duration-200 hover:bg-opacity-80"
            @click="queue.closeTheater()"
          >
            資源詳情
          </RouterLink>
          <div ref="savedPresetsMenuRef" class="relative">
            <button
              type="button"
              class="inline-flex items-center gap-1.5 rounded-lg border border-white/10 bg-secondary px-3 py-2 text-sm text-text-primary transition-colors duration-200 hover:bg-opacity-80"
              :aria-expanded="savedPresetsPanelOpen"
              aria-controls="theater-saved-presets-panel"
              @click="toggleSavedPresetsPanel"
            >
              <span class="hidden sm:inline">收藏的佇列</span>
              <span class="sm:hidden">收藏</span>
              <svg
                class="h-4 w-4 shrink-0 text-text-muted transition-transform duration-200"
                :class="{ 'rotate-180': savedPresetsPanelOpen }"
                fill="none"
                stroke="currentColor"
                viewBox="0 0 24 24"
                aria-hidden="true"
              >
                <path
                  stroke-linecap="round"
                  stroke-linejoin="round"
                  stroke-width="2"
                  d="M19 9l-7 7-7-7"
                />
              </svg>
            </button>
            <div
              v-show="savedPresetsPanelOpen"
              id="theater-saved-presets-panel"
              class="theater-saved-presets-panel absolute right-0 top-[calc(100%+0.5rem)] z-[60] w-[min(20rem,calc(100vw-2rem))] rounded-xl border border-white/10 p-3 shadow-lg"
              role="region"
              aria-label="收藏的播放佇列"
              @click.stop
            >
              <p class="m-0 mb-2 text-xs font-semibold uppercase tracking-wider text-text-muted">
                收藏的佇列
              </p>
              <p
                v-if="!queue.savedQueuePresets.length"
                class="m-0 text-xs leading-relaxed text-text-muted"
              >
                尚無收藏。側欄「儲存目前佇列」可保留排序、項目與播放設定（本機）。
              </p>
              <ul v-else class="m-0 flex max-h-64 list-none flex-col gap-2 overflow-y-auto p-0">
                <li
                  v-for="preset in queue.savedQueuePresets"
                  :key="preset.id"
                  class="rounded-lg border border-white/10 bg-secondary p-2"
                >
                  <div class="flex items-start gap-2">
                    <button
                      type="button"
                      class="min-w-0 flex-1 text-left"
                      @click="loadSavedPreset(preset.id)"
                    >
                      <span class="block truncate text-sm font-medium text-text-primary">{{
                        preset.name
                      }}</span>
                      <span class="mt-0.5 block text-xs text-text-muted"
                        >{{ preset.items.length }} 部<span v-if="presetSettingsLabel(preset)">
                          · {{ presetSettingsLabel(preset) }}</span
                        ></span
                      >
                    </button>
                    <div class="flex shrink-0 flex-col gap-0.5">
                      <button
                        type="button"
                        class="rounded p-1 text-text-muted transition-colors duration-200 hover:bg-white/10 hover:text-text-primary"
                        aria-label="邊看邊編輯區段"
                        title="邊看邊編輯區段"
                        @click="startPresetWatchEdit(preset.id)"
                      >
                        <svg class="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                          <path
                            stroke-linecap="round"
                            stroke-linejoin="round"
                            stroke-width="2"
                            d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z"
                          />
                        </svg>
                      </button>
                      <button
                        type="button"
                        class="shrink-0 rounded p-1 text-text-muted transition-colors duration-200 hover:bg-white/10 hover:text-accent-danger"
                        aria-label="刪除收藏"
                        @click="requestDeletePreset(preset.id)"
                      >
                        <svg class="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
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
                </li>
              </ul>
            </div>
          </div>
          <button
            type="button"
            class="inline-flex items-center gap-1.5 rounded-lg border border-accent-primary/40 bg-accent-primary/15 px-3 py-2 text-sm text-text-primary transition-colors duration-200 hover:bg-accent-primary/25 disabled:cursor-not-allowed disabled:opacity-40"
            :disabled="!queue.canUseQuadTheater"
            title="將畫面切成四格，同時播放四部不同影片"
            @click="enterQuadTheater"
          >
            <svg class="h-4 w-4 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path
                stroke-linecap="round"
                stroke-linejoin="round"
                stroke-width="2"
                d="M4 5h7v7H4V5zm9 0h7v7h-7V5zM4 14h7v7H4v-7zm9 0h7v7h-7v-7z"
              />
            </svg>
            <span class="hidden sm:inline">四格劇院</span>
          </button>
          <button
            type="button"
            class="inline-flex items-center justify-center rounded-lg border border-white/10 bg-secondary p-2 text-text-primary transition-colors duration-200 hover:bg-opacity-80"
            aria-label="關閉劇院模式"
            @click="handleClose"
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

      <div class="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden lg:flex-row">
        <section class="flex min-h-0 min-w-0 flex-1 flex-col gap-3 overflow-hidden p-4 md:p-6">
          <div
            v-if="!queue.hasItems"
            class="flex flex-1 flex-col items-center justify-center gap-4 rounded-xl border border-white/10 bg-secondary p-8 text-center"
          >
            <p class="m-0 max-w-md text-sm text-text-secondary">
              目前播放佇列是空的。可從上方
              <span class="font-medium text-text-primary">「收藏的佇列」</span>
              載入已儲存的排序與區段，或關閉後在資源／推薦卡片加入作品。
            </p>
            <button
              type="button"
              class="inline-flex items-center gap-2 rounded-lg border border-white/10 bg-primary px-4 py-2.5 text-sm font-medium text-text-primary transition-colors duration-200 hover:bg-white/5"
              @click="savedPresetsPanelOpen = true"
            >
              <svg class="h-4 w-4 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path
                  stroke-linecap="round"
                  stroke-linejoin="round"
                  stroke-width="2"
                  d="M5 5a2 2 0 012-2h10a2 2 0 012 2v16l-7-3.5L5 21V5z"
                />
              </svg>
              選擇收藏的佇列
            </button>
          </div>
          <div
            v-else-if="queue.currentItem && !queue.currentItem.hasVideo"
            class="flex flex-1 items-center justify-center rounded-xl border border-white/10 bg-secondary p-8 text-center text-text-secondary"
          >
            {{ queue.currentItem.avid }} 尚未下載
          </div>
          <div
            v-if="queue.isEditingSavedPreset && queue.presetEditDraft"
            class="rounded-xl border border-accent-primary/30 bg-accent-primary/10 px-4 py-3"
          >
            <div class="flex flex-wrap items-start justify-between gap-3">
              <div class="min-w-0">
                <p class="m-0 text-sm font-semibold text-text-primary">
                  編輯收藏：{{ queue.presetEditDraft.name }}
                </p>
                <p class="m-0 mt-1 text-xs text-text-muted">
                  正在播放
                  <span class="font-medium text-text-primary">{{
                    queue.currentItem?.avid || '—'
                  }}</span>
                  · 已設 {{ presetEditCurrentSegmentCount }} 個專用區段（與備註無關）
                </p>
              </div>
              <div class="flex flex-wrap gap-2">
                <button
                  type="button"
                  class="rounded-lg border border-white/10 bg-secondary px-3 py-1.5 text-xs text-text-primary hover:bg-white/5"
                  @click="openPresetEditor(queue.editingSavedPresetId)"
                >
                  排序與名稱…
                </button>
                <button
                  type="button"
                  class="rounded-lg border border-white/10 px-3 py-1.5 text-xs text-text-muted hover:bg-white/5"
                  @click="cancelPresetEditFromTheater"
                >
                  取消
                </button>
                <button
                  type="button"
                  class="rounded-lg bg-accent-primary px-3 py-1.5 text-xs text-white hover:bg-opacity-80"
                  @click="commitPresetEditFromTheater"
                >
                  儲存完成
                </button>
              </div>
            </div>
            <div class="mt-3 flex flex-wrap items-center gap-2 border-t border-white/10 pt-3">
              <button
                v-if="queue.presetEditPendingRangeStart == null"
                type="button"
                class="inline-flex items-center gap-2 rounded-lg border border-accent-secondary/30 bg-accent-secondary/10 px-3 py-2 text-sm text-accent-secondary transition-colors duration-200 hover:bg-accent-secondary/20"
                @click="presetEditMarkRangeStart"
              >
                <svg class="h-4 w-4 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path
                    stroke-linecap="round"
                    stroke-linejoin="round"
                    stroke-width="2"
                    d="M4 8h4v13H4V8zm12 0h4v13h-4V8M8 4v4m8-4v4"
                  />
                </svg>
                <span>區段起點</span>
                <span v-if="theaterPlaybackClock" class="font-medium text-accent-primary">{{
                  theaterPlaybackClock
                }}</span>
              </button>
              <template v-else>
                <span
                  class="inline-flex items-center gap-1 rounded-lg border border-accent-secondary/40 bg-accent-secondary/15 px-2.5 py-2 text-xs text-accent-secondary"
                >
                  起 {{ presetEditPendingStartLabel }}
                </span>
                <button
                  type="button"
                  class="inline-flex items-center gap-2 rounded-lg border border-accent-tertiary/30 bg-accent-tertiary/10 px-3 py-2 text-sm text-accent-tertiary transition-colors duration-200 hover:bg-accent-tertiary/20"
                  @click="presetEditMarkRangeEnd"
                >
                  <svg
                    class="h-4 w-4 shrink-0"
                    fill="none"
                    stroke="currentColor"
                    viewBox="0 0 24 24"
                  >
                    <path
                      stroke-linecap="round"
                      stroke-linejoin="round"
                      stroke-width="2"
                      d="M4 8h4v13H4V8zm12 0h4v13h-4V8M8 4v4m8-4v4"
                    />
                  </svg>
                  <span>區段終點</span>
                  <span v-if="theaterPlaybackClock" class="font-medium">{{
                    theaterPlaybackClock
                  }}</span>
                </button>
                <button
                  type="button"
                  class="rounded-lg px-2 py-2 text-sm text-text-muted hover:bg-white/10"
                  @click="presetEditCancelPendingStart"
                >
                  取消起點
                </button>
              </template>
              <div
                class="inline-flex items-center gap-2 rounded-lg border border-accent-tertiary/30 bg-accent-tertiary/10 px-3 py-2 text-sm text-accent-tertiary"
              >
                <svg class="h-4 w-4 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path
                    stroke-linecap="round"
                    stroke-linejoin="round"
                    stroke-width="2"
                    d="M12 8v4l2.5 1.5M21 12a9 9 0 11-18 0 9 9 0 0118 0z"
                  />
                </svg>
                <span>持續</span>
                <input
                  v-model="presetEditDurationSeconds"
                  type="number"
                  min="1"
                  step="1"
                  inputmode="numeric"
                  placeholder="秒"
                  aria-label="區段持續秒數"
                  class="w-16 rounded-md border border-white/10 bg-secondary px-2 py-1 text-center text-sm tabular-nums text-text-primary outline-none transition-colors duration-200 placeholder:text-text-muted focus:border-accent-tertiary"
                  @keydown.enter.prevent="presetEditAddDurationSegment"
                />
                <span>秒</span>
                <button
                  type="button"
                  class="rounded-md bg-accent-tertiary px-2.5 py-1 text-xs font-medium text-white transition-colors duration-200 hover:bg-opacity-80"
                  @click="presetEditAddDurationSegment"
                >
                  新增
                </button>
              </div>
            </div>
          </div>
          <p
            v-if="queue.currentItem && !queue.isEditingSavedPreset"
            class="m-0 shrink-0 text-sm text-text-muted"
          >
            正在播放
            <span class="font-medium text-text-primary">{{ queue.currentItem.avid }}</span>
            <span v-if="!queue.currentItem.hasVideo" class="text-accent-secondary">
              （未下載）</span
            >
          </p>
          <div
            v-if="queue.hasItems && streamUrl"
            class="theater-video-stage flex min-h-0 min-w-0 flex-1 overflow-hidden rounded-xl bg-black"
          >
            <div class="flex min-h-0 min-w-0 w-full flex-1">
              <!-- video 元素填滿剩餘劇院區域；object-fit 僅縮放影像，原生 controls 仍留在黑框內 -->
              <div ref="videoHostRef" class="theater-video-host relative h-full w-full">
                <video
                  v-for="slot in ['a', 'b']"
                  :key="slot"
                  :ref="(el) => bindVideoSlotRef(slot, el)"
                  class="theater-video absolute inset-0 h-full w-full"
                  :class="{
                    'theater-video--active': isVideoSlotActive(slot),
                    'theater-video--inactive': !isVideoSlotActive(slot),
                    'pointer-events-none':
                      theaterVideoPaused && streamUrl && isVideoSlotActive(slot),
                  }"
                  controls
                  playsinline
                  :preload="theaterVideoPreload"
                  @play="handleTheaterPlay"
                  @pause="handleTheaterPause"
                  @ended="handleEnded"
                  @error="handleVideoError"
                  @timeupdate="syncTheaterPlaybackClock"
                  @loadedmetadata="
                    () => {
                      syncTheaterVideoDuration()
                      syncTheaterPlaybackClock()
                    }
                  "
                />
                <TheaterCenterPlayOverlay
                  :show="Boolean(streamUrl)"
                  :paused="theaterVideoPaused"
                  :host-ref="videoHostRef"
                  :label="`播放 ${queue.currentItem?.avid || '影片'}`"
                  @play="playTheaterFromCenter"
                  @pause="() => videoRef?.pause()"
                  @seek-back="seekTheaterByDelta(-10)"
                  @seek-forward="seekTheaterByDelta(10)"
                />
                <VideoTimestampMarkerBar
                  :markers="noteTimestampMarkers"
                  :pending-range="presetEditPendingRangeForBar"
                  :pin-visible="queue.isEditingSavedPreset"
                  :range-adjustable="queue.isEditingSavedPreset"
                  hide-on-pointer-leave
                  :marker-bar-bottom="20"
                  :duration="videoDuration"
                  :current-time="videoCurrentTime"
                  :video-ref="videoRef"
                  :host-ref="videoHostRef"
                  @seek="seekTheaterVideo"
                  @adjust-range="onAdjustPresetRange"
                  @adjust-pending-start="onAdjustPresetPendingStart"
                />
                <ProgressScrubPreviewOverlay
                  :stream-url="streamUrl"
                  :duration="videoDuration"
                  :video-ref="videoRef"
                  :host-ref="videoHostRef"
                />
              </div>
            </div>
          </div>
        </section>

        <aside
          class="flex w-full shrink-0 flex-col border-t border-white/10 bg-bg-primary lg:w-80 lg:border-t-0 lg:border-l"
        >
          <div class="border-b border-white/10 p-4">
            <p class="m-0 mb-3 text-xs font-semibold uppercase tracking-wider text-text-muted">
              播放設定
            </p>
            <div class="flex flex-col gap-3">
              <label
                class="flex cursor-pointer items-center justify-between gap-3 rounded-xl border border-white/10 bg-bg-secondary p-3 transition-colors duration-200 hover:border-white/20"
              >
                <span class="min-w-0">
                  <span class="block text-sm font-medium text-text-primary">自動連播</span>
                  <span class="mt-0.5 block text-xs text-text-muted">播完後播放下一部</span>
                </span>
                <span class="theater-switch shrink-0">
                  <input
                    v-model="queue.autoPlayNext"
                    type="checkbox"
                    class="theater-switch-input sr-only"
                  />
                  <span class="theater-switch-track"></span>
                </span>
              </label>
              <label
                class="flex cursor-pointer items-center justify-between gap-3 rounded-xl border border-white/10 bg-bg-secondary p-3 transition-colors duration-200 hover:border-white/20"
              >
                <span class="min-w-0">
                  <span class="block text-sm font-medium text-text-primary">自動跳過</span>
                  <span class="mt-0.5 block text-xs text-text-muted">略過失敗或未下載項目</span>
                </span>
                <span class="theater-switch shrink-0">
                  <input
                    v-model="queue.skipOnFailure"
                    type="checkbox"
                    class="theater-switch-input sr-only"
                  />
                  <span class="theater-switch-track"></span>
                </span>
              </label>
              <label
                class="flex cursor-pointer items-center justify-between gap-3 rounded-xl border border-white/10 bg-bg-secondary p-3 transition-colors duration-200 hover:border-white/20"
              >
                <span class="min-w-0">
                  <span class="block text-sm font-medium text-text-primary">只播放區段</span>
                  <span class="mt-0.5 block text-xs text-text-muted"
                    >有區段時只播 [起~迄]；無區段則播整部</span
                  >
                </span>
                <span class="theater-switch shrink-0">
                  <input
                    v-model="queue.playSegmentsOnly"
                    type="checkbox"
                    class="theater-switch-input sr-only"
                  />
                  <span class="theater-switch-track"></span>
                </span>
              </label>
              <label
                class="flex cursor-pointer items-center justify-between gap-3 rounded-xl border border-white/10 bg-bg-secondary p-3 transition-colors duration-200 hover:border-white/20"
                :class="{
                  'opacity-50': queue.isEditingSavedPreset,
                }"
              >
                <span class="min-w-0">
                  <span class="block text-sm font-medium text-text-primary">隨機區間</span>
                  <span class="mt-0.5 block text-xs text-text-muted"
                    >佇列至少 3 個區段時，跨影片隨機跳轉區間</span
                  >
                </span>
                <span class="theater-switch shrink-0">
                  <input
                    v-model="queue.randomSegmentPlayback"
                    type="checkbox"
                    class="theater-switch-input sr-only"
                    :disabled="queue.isEditingSavedPreset"
                  />
                  <span class="theater-switch-track"></span>
                </span>
              </label>
            </div>
            <button
              type="button"
              class="mt-4 inline-flex w-full items-center justify-center gap-2 rounded-lg border border-white/10 bg-bg-secondary px-3 py-2.5 text-sm font-medium text-text-secondary transition-colors duration-200 hover:border-accent-danger/40 hover:bg-accent-danger/10 hover:text-accent-danger disabled:cursor-not-allowed disabled:opacity-40"
              :disabled="!queue.hasItems"
              @click="queue.clearQueue()"
            >
              <svg class="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path
                  stroke-linecap="round"
                  stroke-linejoin="round"
                  stroke-width="2"
                  d="M3 6h18m-2 0-.75 14H5.75L5 6m3 0V4h8v2m-6 4v6m4-6v6"
                />
              </svg>
              清空佇列
            </button>
            <button
              type="button"
              class="mt-2 inline-flex w-full items-center justify-center gap-2 rounded-lg border border-white/10 bg-bg-secondary px-3 py-2.5 text-sm font-medium text-text-primary transition-colors duration-200 hover:bg-white/5 disabled:cursor-not-allowed disabled:opacity-40"
              :disabled="!queue.hasItems"
              @click="openSavePresetDialog"
            >
              <svg class="h-4 w-4 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path
                  stroke-linecap="round"
                  stroke-linejoin="round"
                  stroke-width="2"
                  d="M5 5a2 2 0 012-2h10a2 2 0 012 2v16l-7-3.5L5 21V5z"
                />
              </svg>
              儲存目前佇列
            </button>
          </div>

          <ol class="min-h-0 flex-1 overflow-y-auto p-2 m-0 list-none">
            <li
              v-for="(item, index) in queue.items"
              :key="item.id"
              class="mb-1 flex items-start gap-2 rounded-lg p-2 transition-colors duration-200"
              :class="
                index === queue.currentIndex
                  ? 'bg-accent-primary/15 border border-accent-primary/30'
                  : 'border border-transparent hover:bg-secondary/80'
              "
            >
              <button type="button" class="min-w-0 flex-1 text-left" @click="playRow(index)">
                <span class="block text-xs font-medium text-accent-primary">{{ item.avid }}</span>
                <span class="block truncate text-sm text-text-secondary">{{ item.title }}</span>
                <span v-if="!item.hasVideo" class="text-xs text-text-muted">未下載</span>
              </button>
              <div class="flex shrink-0 flex-col gap-0.5">
                <button
                  type="button"
                  class="rounded p-1 text-text-muted hover:bg-white/10 hover:text-text-primary disabled:opacity-30"
                  :disabled="index === 0"
                  aria-label="上移"
                  @click="queue.moveUp(index)"
                >
                  <svg class="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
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
                  class="rounded p-1 text-text-muted hover:bg-white/10 hover:text-text-primary disabled:opacity-30"
                  :disabled="index >= queue.items.length - 1"
                  aria-label="下移"
                  @click="queue.moveDown(index)"
                >
                  <svg class="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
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
                  class="rounded p-1 text-text-muted hover:bg-white/10 hover:text-accent-primary"
                  aria-label="移除"
                  @click="removeRow(index)"
                >
                  <svg class="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path
                      stroke-linecap="round"
                      stroke-linejoin="round"
                      stroke-width="2"
                      d="M6 18L18 6M6 6l12 12"
                    />
                  </svg>
                </button>
              </div>
            </li>
          </ol>
        </aside>
      </div>
    </div>

    <SavedQueuePresetEditor
      v-model:show="showPresetEditor"
      :preset-id="editingPresetId"
      @saved="onPresetEditorSaved"
    />

    <ConfirmDialog
      v-model:show="showDeletePresetConfirm"
      title="刪除收藏佇列"
      :message="deletePresetMessage"
      type="danger"
      confirm-text="刪除"
      cancel-text="取消"
      @confirm="confirmDeletePreset"
    />

    <div
      v-if="showSavePresetDialog"
      class="fixed inset-0 z-[10100] flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="save-preset-title"
      @click.self="showSavePresetDialog = false"
    >
      <div
        class="w-full max-w-md rounded-2xl border border-white/10 bg-secondary p-5 shadow-lg"
        @click.stop
      >
        <h3 id="save-preset-title" class="m-0 text-lg font-semibold text-text-primary">
          收藏播放佇列
        </h3>
        <p class="mt-2 text-sm text-text-muted">
          會儲存目前 {{ queue.count }} 部作品的順序，以及自動連播、只播放區段等設定。
        </p>
        <label class="mt-4 block">
          <span class="mb-1.5 block text-xs font-medium uppercase tracking-wider text-text-muted"
            >名稱</span
          >
          <input
            v-model="savePresetName"
            type="text"
            maxlength="80"
            placeholder="例如：週末精選"
            class="w-full rounded-lg border border-white/10 bg-primary px-3 py-2 text-sm text-text-primary placeholder:text-muted focus:outline-none focus:ring-2 focus:ring-accent-primary/40"
            @keydown.enter.prevent="confirmSavePreset"
          />
        </label>
        <div class="mt-5 flex justify-end gap-2">
          <button
            type="button"
            class="rounded-lg border border-white/10 px-4 py-2 text-sm text-text-primary transition-colors duration-200 hover:bg-white/5"
            @click="showSavePresetDialog = false"
          >
            取消
          </button>
          <button
            type="button"
            class="rounded-lg bg-accent-primary px-4 py-2 text-sm text-white transition-colors duration-200 hover:bg-opacity-80"
            @click="confirmSavePreset"
          >
            儲存
          </button>
        </div>
      </div>
    </div>
  </Teleport>
</template>

<style>
body.theater-mode-open {
  overflow: hidden;
}

.theater-saved-presets-panel {
  background: var(--bg-primary);
  box-shadow:
    0 12px 40px rgba(0, 0, 0, 0.55),
    0 0 0 1px rgba(255, 255, 255, 0.08);
}

.theater-switch {
  position: relative;
  display: inline-flex;
}

.theater-switch-track {
  position: relative;
  display: block;
  width: 2.75rem;
  height: 1.5rem;
  border: 1px solid var(--border-color);
  border-radius: 999px;
  background: var(--bg-primary);
  transition:
    border-color 0.2s ease,
    background-color 0.2s ease;
}

.theater-switch-track::after {
  position: absolute;
  top: 0.1875rem;
  left: 0.1875rem;
  width: 1rem;
  height: 1rem;
  border-radius: 50%;
  background: var(--text-secondary);
  content: '';
  transition:
    transform 0.2s ease,
    background-color 0.2s ease;
}

.theater-switch-input:checked + .theater-switch-track {
  border-color: var(--accent-primary);
  background: var(--accent-primary);
}

.theater-switch-input:checked + .theater-switch-track::after {
  background: var(--text-primary);
  transform: translateX(1.25rem);
}

.theater-switch-input:focus-visible + .theater-switch-track {
  outline: 2px solid var(--accent-primary);
  outline-offset: 2px;
}

/* 依劇院 flex 區域縮放，勿用 100dvh（會超出黑框與 overlay） */
.theater-video-host {
  line-height: 0;
}

.theater-video {
  display: block;
  width: 100%;
  height: 100%;
  min-width: 0;
  min-height: 0;
  object-fit: contain;
  transition: opacity 160ms ease-out;
}

.theater-video--active {
  opacity: 1;
  z-index: 10;
}

.theater-video--inactive {
  opacity: 0;
  z-index: 0;
  pointer-events: none;
}
</style>

<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue'
import { RouterLink, useRouter } from 'vue-router'
import { resourceApi, downloadApi, collectionsApi, actorApi, xVideoApi } from '../../api/index.js'
import ReelClipCollectionSheet from './ReelClipCollectionSheet.vue'
import { usePlaybackProgress } from '../../composables/usePlaybackProgress.js'
import { displayActorName } from '../../lib/actor-display-name.js'
import { pickRelatedWorkTitle } from '../../lib/related-recommendations.js'
import {
  absorbReelClips,
  chunkResources,
  clipsFromOrderedQueue,
  clipsFromResource,
  collectableClipKey,
  collectableClipRange,
  highlightClipBounds,
  REEL_LOOKAHEAD_SECONDS,
  REEL_PAGE_SIZE,
  reelActorCards,
  reelClipKey,
} from '../../lib/reel-feed.js'
import {
  attachReelPitch,
  reelPitchAttached,
  resumeReelPitch,
  setReelPitchPlaybackRate,
} from '../../lib/reel-pitch.js'
import {
  cancelTheaterVideoLoad,
  isSameTheaterStreamUrl,
  prepareTheaterVideoStreamAtTime,
  theaterStreamIdentity,
  waitForVideoLoadedMetadata,
  waitForVideoSeeked,
} from '../../lib/theater-stream-prepare.js'
import {
  assignReelPlayers,
  desiredReelKeys,
  playerForKey,
  REEL_PREFETCH_AHEAD,
  REEL_PREFETCH_BEHIND,
  reelPlayerIds,
  reelPoolSize,
} from '../../lib/reel-players.js'
import { usePlaybackQueueStore } from '../../stores/playbackQueue.js'
import { useSettingsStore } from '../../stores/settings.js'
import { useToastStore } from '../../stores/toast.js'
import ReelStreamVideo from './ReelStreamVideo.vue'

const DEFAULT_COLLECTION_NAME = '默認收藏'
const BOOKMARK_HOLD_MS = 360
const BOOKMARK_MOVE_PX = 12

const props = defineProps({
  open: {
    type: Boolean,
    default: true,
  },
})

const FETCH_PAGE_SIZE = REEL_PAGE_SIZE
const REEL_CLIP_LENGTHS = [20, 40, 60, 300]
const SWIPE_ARM_PX = 12
const SWIPE_COMMIT_PX = 72
const WHEEL_COMMIT_PX = 80
const WHEEL_LOCK_MS = 420
const BOOST_HOLD_MS = 360
const DOUBLE_TAP_MS = 280
const BOOST_LOCK_PX = 80
const LOCK_RING_LENGTH = 2 * Math.PI * 10
const BOOST_RATE = 2
const LOOKAHEAD_SECONDS = REEL_LOOKAHEAD_SECONDS
const PREFETCH_AHEAD = REEL_PREFETCH_AHEAD
const PREFETCH_BEHIND = REEL_PREFETCH_BEHIND
const POOL_IDS = reelPlayerIds(reelPoolSize(PREFETCH_AHEAD, PREFETCH_BEHIND))
const MAX_PREFETCH_CONCURRENCY = 2
const CAN_PLAY_STATE =
  typeof HTMLMediaElement === 'undefined' ? 3 : HTMLMediaElement.HAVE_FUTURE_DATA

const queue = usePlaybackQueueStore()
const settingsStore = useSettingsStore()
const toastStore = useToastStore()
const clipSeconds = computed(() => {
  if (settingsStore.reelHighlightSeconds === 'full') return 0
  const value = Number(settingsStore.reelHighlightSeconds)
  return REEL_CLIP_LENGTHS.includes(value) ? value : 300
})

const stageRef = ref(null)
const trackRef = ref(null)
const currentVideoRef = ref(null)
const poolIds = POOL_IDS
const playerInstances = new Map()
const assigned = reactive(Object.fromEntries(poolIds.map((id) => [id, ''])))
const stageHeight = ref(typeof window !== 'undefined' ? window.innerHeight : 0)
const dragPx = ref(0)
const animating = ref(false)
const paused = ref(true)
const scrubbing = ref(false)
const PLAYBACK_RATES = [0.5, 1, 1.25, 1.5, 2]
const CLIP_LENGTH_OPTIONS = [
  { value: '20', label: '20秒' },
  { value: '40', label: '40秒' },
  { value: '60', label: '1分' },
  { value: '300', label: '5分' },
  { value: 'full', label: '完整' },
]
const playbackRate = ref(1)
const settingsOpen = ref(false)
const muted = ref(false)
const expanded = ref(false)
const reelRootRef = ref(null)
const boostHold = ref(false)
const boostLocked = ref(false)
const boostLockProgress = ref(0)
const chromeHidden = ref(false)
const currentSeconds = ref(0)
const durationSeconds = ref(0)
const feedReady = ref(false)
const feedError = ref('')
const clips = ref([])
const currentGlobalIndex = ref(0)
/** @type {Map<string, { at: number, timer: number, pending: number | null }>} */
const lookaheadState = new Map()

const total = computed(() => clips.value.length)

const currentItem = computed(() => clips.value[currentGlobalIndex.value] || null)

const currentAvid = computed(() => {
  const item = currentItem.value
  if (!item || item.mediaKind === 'x') return ''
  return item.avid || ''
})
usePlaybackProgress(currentAvid, currentVideoRef)

const visibleSlots = computed(() => {
  const index = currentGlobalIndex.value
  const count = total.value
  const slots = []
  for (let behind = PREFETCH_BEHIND; behind >= 1; behind -= 1) {
    if (index - behind >= 0) slots.push(buildSlot(index - behind, 'prev'))
  }
  if (count === 0 && feedReady.value) return slots
  slots.push(buildSlot(index, 'current'))
  if (!props.open) return slots
  for (let ahead = 1; ahead <= PREFETCH_AHEAD; ahead += 1) {
    if (index + ahead < count) slots.push(buildSlot(index + ahead, 'next'))
  }
  return slots
})

const trackStyle = computed(() => {
  const offset = Math.max(
    0,
    visibleSlots.value.findIndex((slot) => slot.role === 'current')
  )
  const y = -offset * stageHeight.value + dragPx.value
  return {
    transform: `translate3d(0, ${y}px, 0)`,
    transition: animating.value ? 'transform 280ms ease' : 'none',
  }
})

const activePlayerId = computed(() => {
  const key = currentItem.value ? reelClipKey(currentItem.value) : ''
  return playerForKey(poolIds, assigned, key) || poolIds[0]
})

function setPlayerRef(id, inst) {
  if (inst) playerInstances.set(id, inst)
  else playerInstances.delete(id)
}

function playerNode(id) {
  const el = playerInstances.get(id)?.$el
  return el instanceof HTMLVideoElement ? el : null
}

function playerTop(id) {
  const key = assigned[id]
  if (!key) return -2 * stageHeight.value
  const index = visibleSlots.value.findIndex((slot) => reelClipKey(slot.item) === key)
  return (index < 0 ? -2 : index) * stageHeight.value
}

const playerStyle = computed(() =>
  Object.fromEntries(
    poolIds.map((id) => [id, { top: `${playerTop(id)}px`, height: `${stageHeight.value}px` }])
  )
)

function xVideoIdOf(item) {
  const direct = Number(item?.xVideoId)
  if (Number.isInteger(direct) && direct > 0) return direct
  const match = String(item?.avid || '').match(/^x:(\d+)$/i)
  return match ? Number(match[1]) : 0
}

function isXClip(item) {
  return item?.mediaKind === 'x' || xVideoIdOf(item) > 0
}

const favoriteByAvid = ref({})
const favoriteSaving = ref(false)
const likePressed = ref(false)
const likePop = ref(false)

function favoriteKey() {
  const item = currentItem.value
  if (isXClip(item)) return `x:${xVideoIdOf(item)}`
  return String(currentAvid.value || '').trim()
}

const currentFavorite = computed(() => Boolean(favoriteByAvid.value[favoriteKey()]))

async function refreshFavorite() {
  const avid = favoriteKey()
  if (!avid || Object.prototype.hasOwnProperty.call(favoriteByAvid.value, avid)) return
  if (isXClip(currentItem.value)) {
    favoriteByAvid.value = {
      ...favoriteByAvid.value,
      [avid]: Boolean(currentItem.value.is_favorite),
    }
    return
  }
  try {
    const response = await resourceApi.getMetadata(avid)
    if (favoriteKey() !== avid) return
    favoriteByAvid.value = {
      ...favoriteByAvid.value,
      [avid]: Boolean(response.data?.is_favorite),
    }
  } catch {
    // 讀不到時先顯示未喜愛，點擊仍會寫入。
  }
}

function playLikePop() {
  likePop.value = false
  window.requestAnimationFrame(() => {
    likePop.value = true
  })
}

function onLikePointerDown(event) {
  if (event.pointerType === 'mouse' && event.button !== 0) return
  likePop.value = false
  likePressed.value = true
}

function onLikePointerCancel() {
  likePressed.value = false
}

async function toggleFavorite() {
  const avid = favoriteKey()
  if (!avid || favoriteSaving.value) return
  const next = !currentFavorite.value
  favoriteByAvid.value = { ...favoriteByAvid.value, [avid]: next }
  favoriteSaving.value = true
  try {
    if (isXClip(currentItem.value)) {
      await xVideoApi.update(xVideoIdOf(currentItem.value), { is_favorite: next })
    } else {
      await resourceApi.updateStatus(avid, { is_favorite: next })
    }
    toastStore.success(next ? '已標為喜愛' : '已取消喜愛')
  } catch (err) {
    favoriteByAvid.value = { ...favoriteByAvid.value, [avid]: !next }
    toastStore.error(err?.message || '更新喜愛狀態失敗')
  } finally {
    favoriteSaving.value = false
  }
}

function onLikePointerUp(event) {
  if (!likePressed.value) return
  if (event.pointerType === 'mouse' && event.button !== 0) {
    likePressed.value = false
    return
  }
  likePressed.value = false
  playLikePop()
  void toggleFavorite()
}

watch(
  favoriteKey,
  () => {
    likePressed.value = false
    likePop.value = false
    void refreshFavorite()
  },
  { immediate: true }
)

const collectionSheetOpen = ref(false)
const savedClipCollectionIds = ref([])
const clipSaved = computed(() =>
  bookmarkOptimistic.value == null
    ? savedClipCollectionIds.value.length > 0
    : bookmarkOptimistic.value
)

function clipIdentity(item) {
  return collectableClipKey(item?.avid, collectableClipRange(item, null, 0))
}

function liveClipIdentity() {
  return collectableClipKey(currentItem.value?.avid, savedClip.value)
}

async function refreshClipSaved() {
  const item = currentItem.value
  if (isXClip(item)) {
    savedClipCollectionIds.value = []
    return
  }
  const identity = liveClipIdentity()
  if (!identity) {
    savedClipCollectionIds.value = []
    return
  }
  try {
    const response = await collectionsApi.getMembership(item.avid)
    if (liveClipIdentity() !== identity) return
    const clips = Array.isArray(response.data?.clips) ? response.data.clips : []
    savedClipCollectionIds.value = clips
      .filter(
        (clip) =>
          clipIdentity({
            avid: item.avid,
            clipStart: clip.clip_start,
            clipEnd: clip.clip_end,
          }) === identity
      )
      .map((clip) => Number(clip.collection_id))
  } catch {
    if (liveClipIdentity() === identity) savedClipCollectionIds.value = []
  }
}

function openClipCollectionSheet() {
  if (isXClip(currentItem.value)) return
  if (!liveClipIdentity()) {
    toastStore.info('這段還沒準備好，請稍後再收藏')
    return
  }
  collectionSheetOpen.value = true
}

const bookmarkSaving = ref(false)
const bookmarkPressed = ref(false)
const bookmarkPop = ref(false)
const bookmarkOptimistic = ref(null)
let bookmarkTimer = 0
let bookmarkHoldFired = false
let suppressBookmarkClick = false
let bookmarkMoved = false
let bookmarkOrigin = null

function clearBookmarkTimer() {
  window.clearTimeout(bookmarkTimer)
  bookmarkTimer = 0
  bookmarkOrigin = null
}

function playBookmarkPop() {
  bookmarkPop.value = false
  window.requestAnimationFrame(() => {
    bookmarkPop.value = true
  })
}

function onBookmarkPointerDown(event) {
  if (event.pointerType === 'mouse' && event.button !== 0) return
  bookmarkHoldFired = false
  bookmarkMoved = false
  suppressBookmarkClick = false
  bookmarkPop.value = false
  bookmarkPressed.value = true
  clearBookmarkTimer()
  bookmarkOrigin = { x: event.clientX, y: event.clientY }
  bookmarkTimer = window.setTimeout(() => {
    bookmarkTimer = 0
    bookmarkHoldFired = true
  }, BOOKMARK_HOLD_MS)
}

function onBookmarkPointerMove(event) {
  if (!bookmarkOrigin || !bookmarkTimer) return
  const dx = event.clientX - bookmarkOrigin.x
  const dy = event.clientY - bookmarkOrigin.y
  if (dx * dx + dy * dy < BOOKMARK_MOVE_PX * BOOKMARK_MOVE_PX) return
  bookmarkMoved = true
  bookmarkHoldFired = false
  bookmarkPressed.value = false
  clearBookmarkTimer()
}

function onBookmarkPointerUp() {
  const held = bookmarkHoldFired
  const moved = bookmarkMoved
  bookmarkHoldFired = false
  bookmarkPressed.value = false
  clearBookmarkTimer()
  if (held) {
    suppressBookmarkClick = true
    window.setTimeout(() => openClipCollectionSheet(), 0)
    return
  }
  if (!moved) playBookmarkPop()
}

function onBookmarkPointerCancel() {
  bookmarkHoldFired = false
  bookmarkPressed.value = false
  clearBookmarkTimer()
}

async function ensureDefaultCollection() {
  const response = await collectionsApi.getList()
  const collections = Array.isArray(response.data) ? response.data : []
  const existing = collections.find((entry) => entry?.name === DEFAULT_COLLECTION_NAME)
  if (existing) return existing
  try {
    const created = await collectionsApi.create({ name: DEFAULT_COLLECTION_NAME })
    return created.data
  } catch (err) {
    const again = await collectionsApi.getList()
    const found = (Array.isArray(again.data) ? again.data : []).find(
      (entry) => entry?.name === DEFAULT_COLLECTION_NAME
    )
    if (found) return found
    throw err
  }
}

async function toggleDefaultClipCollection() {
  const item = currentItem.value
  const clip = savedClip.value
  const identity = liveClipIdentity()
  if (!identity || bookmarkSaving.value) {
    if (!identity && !bookmarkSaving.value) toastStore.info('這段還沒準備好，請稍後再收藏')
    return
  }
  bookmarkSaving.value = true
  if (!clipSaved.value) bookmarkOptimistic.value = true
  try {
    const target = await ensureDefaultCollection()
    if (liveClipIdentity() !== identity) return
    const targetId = Number(target?.id)
    if (!targetId) throw new Error('無法建立默認收藏')
    const saved = savedClipCollectionIds.value.includes(targetId)
    if (saved) {
      await collectionsApi.removeItem(targetId, item.avid, clip)
      if (liveClipIdentity() !== identity) return
      savedClipCollectionIds.value = savedClipCollectionIds.value.filter((id) => id !== targetId)
      toastStore.success('已從默認收藏移除')
      return
    }
    await collectionsApi.addItem(targetId, item.avid, clip)
    if (liveClipIdentity() !== identity) return
    if (!savedClipCollectionIds.value.includes(targetId)) {
      savedClipCollectionIds.value = [...savedClipCollectionIds.value, targetId]
    }
    toastStore.success('已加入默認收藏')
  } catch (err) {
    toastStore.error(err?.message || '收藏失敗')
  } finally {
    bookmarkOptimistic.value = null
    bookmarkSaving.value = false
  }
}

function onBookmarkClick() {
  if (suppressBookmarkClick || bookmarkMoved) {
    suppressBookmarkClick = false
    bookmarkMoved = false
    return
  }
  void toggleDefaultClipCollection()
}

function onClipMembership(ids) {
  savedClipCollectionIds.value = Array.isArray(ids) ? ids.map((id) => Number(id)) : []
}

const router = useRouter()
const brokenActorAvatars = ref(new Set())

function reelActorViews(item) {
  const cards = Array.isArray(item?.actorCards) ? item.actorCards : []
  const language = settingsStore.actorNameLanguage
  return cards.slice(0, 3).map((actor) => {
    const name = displayActorName(actor, language)
    const id = Number(actor.id)
    const creator = actor.kind === 'creator'
    const brokenKey = `${creator ? 'creator' : 'actor'}:${id}`
    return {
      id,
      kind: creator ? 'creator' : 'actor',
      name,
      initial: Array.from(name)[0] || '·',
      avatarUrl:
        actor.hasAvatar && !brokenActorAvatars.value.has(brokenKey)
          ? creator
            ? xVideoApi.avatarUrl(id)
            : actorApi.getAvatarUrl(id)
          : '',
    }
  })
}

function reelActorLabel(item) {
  const language = settingsStore.actorNameLanguage
  const names = (Array.isArray(item?.actorCards) ? item.actorCards : [])
    .map((actor) => displayActorName(actor, language))
    .filter(Boolean)
  if (names.length <= 2) return names.join('、')
  return `${names[0]}、${names[1]} 等 ${names.length} 人`
}

function markActorAvatarBroken(actor) {
  const next = new Set(brokenActorAvatars.value)
  const kind = actor?.kind === 'creator' ? 'creator' : 'actor'
  next.add(`${kind}:${Number(actor?.id)}`)
  brokenActorAvatars.value = next
}

function openReelActor(actor) {
  if (!actor?.id) return
  closeReel()
  if (actor.kind === 'creator') {
    router.push({ name: 'XCreatorVideos', params: { creatorId: String(actor.id) } })
    return
  }
  router.push({ name: 'ActorResources', params: { actorId: String(actor.id) } })
}

const captionLayers = computed(() => {
  const list = clips.value
  const index = currentGlobalIndex.value
  const height = stageHeight.value || 1
  const shift = Math.max(-1, Math.min(1, dragPx.value / height))
  const specs = [
    { item: list[index - 1], index: index - 1, weight: Math.max(0, shift), travel: shift - 1 },
    { item: list[index], index, weight: 1 - Math.abs(shift), travel: shift },
    { item: list[index + 1], index: index + 1, weight: Math.max(0, -shift), travel: shift + 1 },
  ]
  return specs
    .filter((layer) => layer.item)
    .map((layer) => ({
      key: `${layer.item.queueId || layer.item.avid}-${layer.item.clipIndex ?? 0}`,
      title: isXClip(layer.item)
        ? String(layer.item.title || '').trim()
        : displayTitle(layer.item) || layer.item.avid || '—',
      x: isXClip(layer.item),
      actors: reelActorViews(layer.item),
      actorLabel: reelActorLabel(layer.item),
      offset: `${layer.travel * height}px`,
      flow: layer.index === index,
      hidden: layer.weight < 0.5,
    }))
})

const clipWindow = computed(() => {
  const item = currentItem.value
  const media = Number(durationSeconds.value) || Number(item?.duration) || 0
  const bounds = clipBounds(item, media)
  const raw = Number.isFinite(bounds.end) ? Math.max(0, bounds.end - bounds.start) : 0
  const cap = item?.highlightWindow && clipSeconds.value > 0 ? clipSeconds.value : raw
  const length = Math.min(raw, cap)
  return { start: bounds.start, end: bounds.start + length, length }
})

const savedClip = computed(() =>
  collectableClipRange(
    currentItem.value,
    clipWindow.value,
    Number(durationSeconds.value) || Number(currentItem.value?.duration) || 0
  )
)

const captionExpanded = ref(false)
const captionMaxHeight = ref('')
const captionTransition = ref(true)
let captionNode = null

function setCaptionNode(el) {
  captionNode = el instanceof Element ? el : null
}

function slideCaption(open) {
  const el = captionNode
  const text = el?.querySelector('.reel-caption')
  if (!el || !text) return
  const line = parseFloat(getComputedStyle(text).lineHeight) || 22
  const collapsed = Math.round(line * 2)
  const cap = Math.round((stageHeight.value || window.innerHeight) * 0.42)
  const full = Math.max(collapsed, Math.min(text.scrollHeight, Math.max(cap, collapsed)))
  const current = Math.round(el.getBoundingClientRect().height) || collapsed
  captionTransition.value = false
  captionMaxHeight.value = `${current}px`
  requestAnimationFrame(() => {
    captionTransition.value = true
    requestAnimationFrame(() => {
      captionMaxHeight.value = `${open ? full : collapsed}px`
    })
  })
}

function setCaptionOpen(open, animate = true) {
  if (captionExpanded.value === open) return
  captionExpanded.value = open
  if (!animate) {
    captionMaxHeight.value = ''
    return
  }
  slideCaption(open)
}

function toggleCaption() {
  setCaptionOpen(!captionExpanded.value)
}

function onCaptionPointerUp(event, isCurrent) {
  if (!isCurrent || event.button !== 0) return
  toggleCaption()
}

watch(
  liveClipIdentity,
  () => {
    captionExpanded.value = false
    captionMaxHeight.value = ''
    captionTransition.value = true
    collectionSheetOpen.value = false
    bookmarkOptimistic.value = null
    bookmarkPressed.value = false
    bookmarkPop.value = false
    void refreshClipSaved()
  },
  { immediate: true }
)

const progressRatio = computed(() => {
  const { start, length } = clipWindow.value
  if (!length) return 0
  return Math.min(1, Math.max(0, (currentSeconds.value - start) / length))
})

function formatReelClock(seconds, referenceDuration) {
  const total = Math.max(0, Math.floor(Number(seconds) || 0))
  const hours = Math.floor(total / 3600)
  const minutes = Math.floor((total % 3600) / 60)
  const remainder = total % 60
  const showHours = Number(referenceDuration) >= 3600 || hours > 0
  if (showHours) {
    const hh = String(hours).padStart(2, '0')
    const mm = String(minutes).padStart(2, '0')
    const ss = String(remainder).padStart(2, '0')
    return `${hh}:${mm}:${ss}`
  }
  return `${minutes}:${String(remainder).padStart(2, '0')}`
}

const formattedScrubCurrent = computed(() =>
  formatReelClock(
    Math.min(clipWindow.value.length, Math.max(0, currentSeconds.value - clipWindow.value.start)),
    clipWindow.value.length
  )
)
const formattedScrubDuration = computed(() =>
  formatReelClock(clipWindow.value.length, clipWindow.value.length)
)
const clipElapsedSeconds = computed(() => {
  const { start, length } = clipWindow.value
  return Math.min(length, Math.max(0, currentSeconds.value - start))
})
const formattedPlayhead = computed(() => {
  const { length } = clipWindow.value
  const elapsed = clipElapsedSeconds.value
  if (settingsStore.reelTimeDisplay === 'elapsed') {
    return formatReelClock(elapsed, length)
  }
  return `-${formatReelClock(Math.max(0, length - elapsed), length)}`
})
const speedLabel = computed(() => `${effectiveRate()}x`)
const playbackSlide = ref('reel-up')
const rateSlide = ref('reel-up')
const muteSlide = ref('reel-up')

watch(paused, (isPaused) => {
  playbackSlide.value = isPaused ? 'reel-down' : 'reel-up'
})
watch(speedLabel, (next, prev) => {
  rateSlide.value = parseFloat(next) >= parseFloat(prev) ? 'reel-up' : 'reel-down'
})
watch(muted, (isMuted) => {
  muteSlide.value = isMuted ? 'reel-down' : 'reel-up'
})

let resizeObserver = null
let pointerId = null
let startX = 0
let startY = 0
let gestureLock = ''
let boostTimer = null
let boostGesture = false
let unlockGesture = false
let prefetchArmed = false

function itemAt(globalIndex) {
  if (globalIndex < 0 || globalIndex >= clips.value.length) return null
  return clips.value[globalIndex] || null
}

function buildSlot(globalIndex, role) {
  const item = itemAt(globalIndex)
  return {
    role,
    key: item ? reelClipKey(item) : `pending-${globalIndex}`,
    pending: !item,
    item,
  }
}

function displayTitle(item) {
  if (!item) return ''
  if (isXClip(item)) return String(item.title || '').trim()
  return pickRelatedWorkTitle(item, settingsStore.displayTitle)
}

function clipCue(item) {
  if (item?.highlightWindow) {
    const duration = Number(item.duration) || 0
    if (duration > 0) return highlightClipBounds(item, duration, clipSeconds.value).start
  }
  const cue = Number(item?.clipStart)
  return Number.isFinite(cue) && cue > 0 ? cue : 0
}

function streamUrl(item) {
  if (isXClip(item)) return item.playbackUrl || xVideoApi.streamUrl(xVideoIdOf(item))
  if (!item?.avid) return ''
  const cue = encodeURIComponent(clipCue(item))
  return `${downloadApi.getStreamUrl(item.avid)}?lookahead=${LOOKAHEAD_SECONDS}&cue=${cue}`
}

function slotKeepsStream(slot) {
  return Boolean(slot.item?.avid) && slot.role === 'current'
}

function releasePassedLookahead() {
  const keep = new Set()
  for (const slot of visibleSlots.value) {
    if (!slotKeepsStream(slot)) continue
    const id = String(slot.item?.avid || '').trim()
    if (id) keep.add(id)
  }
  for (const [id, state] of lookaheadState) {
    if (keep.has(id)) continue
    if (state.timer) window.clearTimeout(state.timer)
    lookaheadState.delete(id)
  }
}

function reportLookahead(avid, seconds, force = false, cue = 0) {
  if (!props.open) return
  const id = String(avid || '').trim()
  if (!id || id.startsWith('x:')) return
  const position = Math.max(0, Number(seconds) || 0)
  const now = performance.now()
  let state = lookaheadState.get(id)
  if (!state) {
    state = { at: 0, timer: 0, pending: null }
    lookaheadState.set(id, state)
  }
  const minGap = force ? 300 : 1000
  const send = (value) => {
    state.at = performance.now()
    state.pending = null
    void downloadApi.setLookahead(id, value, cue, LOOKAHEAD_SECONDS).catch(() => {})
  }
  if (now - state.at >= minGap) {
    send(position)
    return
  }
  state.pending = position
  if (state.timer) return
  state.timer = window.setTimeout(
    () => {
      state.timer = 0
      if (state.pending == null) return
      send(state.pending)
    },
    Math.max(0, minGap - (now - state.at))
  )
}

function clearLookaheadTimers() {
  for (const state of lookaheadState.values()) {
    if (state.timer) window.clearTimeout(state.timer)
  }
  lookaheadState.clear()
}

async function fetchDownloadedPage(page) {
  const params = {
    downloaded_feed: true,
    file_exists: true,
    sort_by: 'video_create_time',
    order: 'desc',
    page_size: FETCH_PAGE_SIZE,
  }
  if (page == null) {
    const anchor = String(queue.currentItem?.avid || '').trim()
    if (anchor) params.anchor_avid = anchor
  } else {
    params.page = page
  }
  const response = await resourceApi.getList(params)
  return {
    items: Array.isArray(response.data) ? response.data : [],
    pagination: response.pagination || {},
  }
}

let idleHandle = 0
let idleMode = ''
let idleResolve = null

function cancelFeedIdle() {
  const resolve = idleResolve
  idleResolve = null
  if (idleHandle) {
    if (idleMode === 'idle' && typeof cancelIdleCallback === 'function') {
      cancelIdleCallback(idleHandle)
    } else {
      clearTimeout(idleHandle)
    }
    idleHandle = 0
  }
  resolve?.()
}

function waitFeedIdle() {
  cancelFeedIdle()
  return new Promise((resolve) => {
    let settled = false
    const finish = () => {
      if (settled) return
      settled = true
      idleHandle = 0
      if (idleResolve === finish) idleResolve = null
      resolve()
    }
    idleResolve = finish
    if (typeof requestIdleCallback === 'function') {
      idleMode = 'idle'
      idleHandle = requestIdleCallback(finish, { timeout: 800 })
    } else {
      idleMode = 'timeout'
      idleHandle = window.setTimeout(finish, 32)
    }
  })
}

function createClipSource(seconds) {
  const cache = new Map()
  return (resource) => {
    const avid = String(resource?.avid || '')
      .trim()
      .toUpperCase()
    const key = avid || `anon:${cache.size}`
    if (!cache.has(key)) cache.set(key, clipsFromResource(resource, seconds))
    return cache.get(key)
  }
}

function openingClip(resources, anchor, clipsFor) {
  const anchorKey = String(anchor || '')
    .trim()
    .toUpperCase()
  const resource =
    resources.find(
      (item) =>
        String(item?.avid || '')
          .trim()
          .toUpperCase() === anchorKey
    ) || resources[0]
  const clipsForResource = resource ? clipsFor(resource) : []
  if (!clipsForResource.length) return null
  if (
    !anchorKey ||
    String(resource.avid || '')
      .trim()
      .toUpperCase() !== anchorKey
  ) {
    return clipsForResource[0]
  }
  return clipsForResource[Math.floor(Math.random() * clipsForResource.length)]
}

function openingXClip(videos, anchor, clipsFor) {
  const anchorId = Number(String(anchor || '').replace(/^x:/i, ''))
  const video = videos.find((item) => Number(item?.id) === anchorId) || videos[0]
  const clips = video ? clipsFor(video) : []
  if (!clips.length) return null
  if (!anchorId || Number(video.id) !== anchorId) return clips[0]
  return clips[Math.floor(Math.random() * clips.length)]
}

let loadGeneration = 0
let loadedMode = ''
let loadedSource = ''
let orderedAdvanceLock = false

const FEED_SOURCE_OPTIONS = [
  { value: 'library', label: '資源庫' },
  { value: 'x', label: 'X' },
  { value: 'both', label: '一起' },
]

function feedSource() {
  const value = settingsStore.reelFeedSource
  if (value === 'x' || value === 'both' || value === 'library') return value
  return 'library'
}

function clipsFromXVideo(video, seconds) {
  const id = Number(video?.id)
  if (!Number.isInteger(id) || id <= 0 || video?.file_exists === false) return []
  return clipsFromResource(
    { avid: `x:${id}`, duration: Number(video.duration) || 0, actor_cards: [] },
    seconds
  ).map((clip) => ({
    ...clip,
    mediaKind: 'x',
    xVideoId: id,
    title: String(video.title || '').trim(),
    playbackUrl: xVideoApi.streamUrl(id),
    is_favorite: Boolean(video.is_favorite),
    actorCards: reelActorCards({ actor_cards: video?.creators }).map((card) => ({
      ...card,
      kind: 'creator',
    })),
  }))
}

async function fetchXPage(page) {
  const response = await xVideoApi.list({
    page: page || 1,
    page_size: FETCH_PAGE_SIZE,
  })
  const items = (Array.isArray(response.data) ? response.data : []).filter(
    (item) => item.file_exists !== false
  )
  return { items, pagination: response.pagination || {} }
}

async function loadXFeed(generation) {
  const clipsFor = (video) => clipsFromXVideo(video, clipSeconds.value)
  const first = await fetchXPage(1)
  if (generation !== loadGeneration) return
  const openingPool = first.items.flatMap((item) => clipsFor(item))
  if (openingPool.length) {
    clips.value = [openingPool[Math.floor(Math.random() * openingPool.length)]]
    currentGlobalIndex.value = 0
  }
  feedReady.value = true
  const pages = Math.max(1, Number(first.pagination.pages) || 1)
  await mergeResourcePage(first.items, clipsFor, generation)
  for (let page = 2; page <= pages; page += 1) {
    if (generation !== loadGeneration) return
    const batch = await fetchXPage(page)
    if (generation !== loadGeneration) return
    await mergeResourcePage(batch.items, clipsFor, generation)
  }
}

async function loadMixedFeed(generation) {
  const seconds = clipSeconds.value
  const libraryClips = createClipSource(seconds)
  const xClips = (video) => clipsFromXVideo(video, seconds)
  const anchor = String(queue.currentItem?.avid || '').trim()
  let libraryFirst = { items: [], pagination: {} }
  let xFirst = { items: [], pagination: {} }
  let libraryFailed = false
  let xFailed = false
  try {
    libraryFirst = await fetchDownloadedPage(null)
  } catch {
    libraryFailed = true
  }
  try {
    xFirst = await fetchXPage(1)
  } catch {
    xFailed = true
  }
  if (generation !== loadGeneration) return
  const opening = String(anchor).toLowerCase().startsWith('x:')
    ? openingXClip(xFirst.items, anchor, xClips) ||
      openingClip(libraryFirst.items, '', libraryClips)
    : openingClip(libraryFirst.items, anchor, libraryClips) ||
      openingXClip(xFirst.items, '', xClips)
  if (opening) {
    clips.value = [opening]
    currentGlobalIndex.value = 0
  }
  feedReady.value = true
  await mergeResourcePage(libraryFirst.items, libraryClips, generation)
  await mergeResourcePage(xFirst.items, xClips, generation)
  const libraryPages = Math.max(1, Number(libraryFirst.pagination.pages) || 1)
  const xPages = Math.max(1, Number(xFirst.pagination.pages) || 1)
  const libraryStart = Math.max(1, Number(libraryFirst.pagination.page) || 1)
  const last = Math.max(libraryFailed ? 0 : libraryPages, xFailed ? 0 : xPages)
  for (let page = 1; page <= last; page += 1) {
    if (generation !== loadGeneration) return
    if (!libraryFailed && page !== libraryStart && page <= libraryPages) {
      try {
        const batch = await fetchDownloadedPage(page)
        if (generation !== loadGeneration) return
        await mergeResourcePage(batch.items, libraryClips, generation)
      } catch {
        libraryFailed = true
      }
    }
    if (!xFailed && page > 1 && page <= xPages) {
      try {
        const batch = await fetchXPage(page)
        if (generation !== loadGeneration) return
        await mergeResourcePage(batch.items, xClips, generation)
      } catch {
        xFailed = true
      }
    }
  }
  if (generation === loadGeneration && !clips.value.length) {
    feedError.value = '沒有可播放的影片'
  }
}

async function mergeResourcePage(resources, clipsFor, generation) {
  const pageClips = []
  for (const group of chunkResources(resources, FETCH_PAGE_SIZE)) {
    await waitFeedIdle()
    if (generation !== loadGeneration) return
    for (const resource of group) {
      pageClips.push(...clipsFor(resource))
    }
  }
  if (!pageClips.length || generation !== loadGeneration) return
  clips.value = absorbReelClips(clips.value, pageClips, currentGlobalIndex.value)
}

function loadOrderedQueue() {
  const list = clipsFromOrderedQueue(queue.items)
  clips.value = list
  const currentId = queue.items[queue.currentIndex]?.id
  const found = list.findIndex((clip) => clip.queueId && clip.queueId === currentId)
  currentGlobalIndex.value = found >= 0 ? found : 0
  feedError.value = list.length ? '' : '清單裡沒有可播放的影片'
  feedReady.value = true
}

async function loadInitial() {
  const generation = ++loadGeneration
  cancelFeedIdle()
  if (queue.orderedQueuePlayback) {
    loadOrderedQueue()
    loadedMode = 'ordered'
    loadedSource = 'ordered'
    return
  }
  const source = feedSource()
  if (loadedMode === 'ordered' || loadedSource !== source) {
    clips.value = []
    currentGlobalIndex.value = 0
    feedReady.value = false
  }
  loadedMode = 'feed'
  loadedSource = source
  const seconds = clipSeconds.value
  const clipsFor = createClipSource(seconds)
  feedError.value = ''
  try {
    if (source === 'x') {
      await loadXFeed(generation)
      if (generation !== loadGeneration) return
      if (!clips.value.length) feedError.value = '沒有可播放的 X 影片'
      feedReady.value = true
      return
    }
    if (source === 'both') {
      await loadMixedFeed(generation)
      if (generation !== loadGeneration) return
      feedReady.value = true
      return
    }
    const anchor = String(queue.currentItem?.avid || '').trim()
    const first = await fetchDownloadedPage(null)
    if (generation !== loadGeneration) return
    const opening = openingClip(first.items, anchor, clipsFor)
    if (opening) {
      clips.value = [opening]
      currentGlobalIndex.value = 0
    }
    feedReady.value = true
    const firstPage = Math.max(1, Number(first.pagination.page) || 1)
    const pages = Math.max(firstPage, Number(first.pagination.pages) || 1)
    await mergeResourcePage(first.items, clipsFor, generation)
    for (let page = 1; page <= pages; page += 1) {
      if (page === firstPage) continue
      if (generation !== loadGeneration) return
      const batch = await fetchDownloadedPage(page)
      if (generation !== loadGeneration) return
      await mergeResourcePage(batch.items, clipsFor, generation)
    }
  } catch {
    if (generation !== loadGeneration) return
    if (!clips.value.length) feedError.value = '無法載入已下載影片'
    feedReady.value = true
  }
}

function releasePlayer(id) {
  const node = playerNode(id)
  const src = node?.currentSrc || node?.getAttribute?.('src') || ''
  const identity = theaterStreamIdentity(src)
  if (node) cancelTheaterVideoLoad(node)
  assigned[id] = ''
  if (identity) void downloadApi.releaseLookahead(identity.avid, identity.cue).catch(() => {})
}

function onPlayerPlay(id) {
  if (id === activePlayerId.value) onVideoPlay({ role: 'current' })
}

function onPlayerPause(id) {
  if (id === activePlayerId.value) onVideoPause({ role: 'current' })
}

function onPlayerTime(id, event) {
  if (id !== activePlayerId.value) return
  onVideoTime({ role: 'current', item: currentItem.value }, event)
}

function onPlayerMetadata(id, event) {
  if (id !== activePlayerId.value) return
  onClipMetadata({ role: 'current', item: currentItem.value }, event)
}

function syncCurrentVideo() {
  const video = playerNode(activePlayerId.value)
  if (currentVideoRef.value !== video) currentVideoRef.value = video
}

function pauseInactive() {
  for (const id of poolIds) {
    if (id === activePlayerId.value) continue
    playerNode(id)?.pause()
  }
}

function reconcileAssignments() {
  const keys = clips.value.map((clip) => reelClipKey(clip))
  const desired = desiredReelKeys(keys, currentGlobalIndex.value, PREFETCH_AHEAD, PREFETCH_BEHIND)
  const { assignments, evict } = assignReelPlayers(poolIds, assigned, desired)
  for (const id of evict) releasePlayer(id)
  for (const id of poolIds) assigned[id] = assignments[id] || ''
}

function clipBounds(item, mediaDuration) {
  const media = Number(mediaDuration) || 0
  if (item?.clipWhole) {
    return { start: 0, end: media > 0 ? media : Number.POSITIVE_INFINITY }
  }
  const plannedStart = Number(item?.clipStart) || 0
  const plannedEnd = Number(item?.clipEnd) || 0
  if (item?.highlightWindow && plannedEnd > plannedStart) {
    if (media > 0 && (plannedStart >= media || plannedEnd > media + 0.05)) {
      return highlightClipBounds(item, media, clipSeconds.value)
    }
    return { start: plannedStart, end: plannedEnd }
  }
  if (item?.highlightWindow) return highlightClipBounds(item, media, clipSeconds.value)
  const start = Math.max(0, plannedStart)
  let end = plannedEnd
  if (media > 0) end = Math.min(end || media, media)
  if (!(end > start)) end = start + clipSeconds.value
  return { start, end }
}

function highlightNeedsFileDuration(item) {
  const start = Number(item?.clipStart) || 0
  const end = Number(item?.clipEnd) || 0
  return Boolean(item?.highlightWindow) && !(end > start)
}

async function settleHighlight(video, item) {
  if (!video || !highlightNeedsFileDuration(item)) return
  try {
    await waitForVideoLoadedMetadata(video)
  } catch {
    return
  }
  const { start, end } = clipBounds(item, Number(video.duration))
  if (!(end > start)) return
  if (Math.abs((Number(video.currentTime) || 0) - start) > 0.05) {
    video.currentTime = start
    try {
      await waitForVideoSeeked(video)
    } catch {
      return
    }
  }
}

function placeInClip(video, item) {
  if (!video || !item) return
  const { start, end } = clipBounds(item, Number(video.duration))
  const time = video.currentTime || 0
  if (time < start || time >= end - 0.05) video.currentTime = start
}

function holdInsideClip(video, item) {
  if (!video || !item || scrubbing.value) return
  const { start, end } = clipBounds(item, Number(video.duration))
  const time = video.currentTime || 0
  if (time < start) {
    video.currentTime = start
    return
  }
  if (time >= end - 0.05) {
    if (
      (queue.orderedQueuePlayback || settingsStore.reelAutoAdvance) &&
      !orderedAdvanceLock &&
      !animating.value &&
      pointerId == null &&
      currentGlobalIndex.value < total.value - 1
    ) {
      orderedAdvanceLock = true
      video.pause()
      animateBy(-(stageHeight.value || 1), 1)
      return
    }
    if (Math.abs(time - end) > 0.05) video.currentTime = end
    if (!video.paused) video.pause()
  }
}

const prepareTails = new WeakMap()
let playbackToken = 0

function chainPrepare(video, task) {
  const previous = prepareTails.get(video) || Promise.resolve()
  const next = previous.catch(() => {}).then(task)
  prepareTails.set(
    video,
    next.catch(() => {})
  )
  return next
}

function needsOpeningSeek(video, item) {
  const { start, end } = clipBounds(item, Number(video?.duration))
  const time = Number(video?.currentTime) || 0
  return time < start || time >= end - 0.05
}

async function playCurrent() {
  if (!props.open) return
  const token = ++playbackToken
  await nextTick()
  if (token !== playbackToken || !props.open) return
  const item = currentItem.value
  if (!item?.avid) return
  reconcileAssignments()
  syncCurrentVideo()
  pauseInactive()
  const video = currentVideoRef.value
  if (!video) return
  const url = streamUrl(item)
  const start = clipCue(item)
  try {
    await chainPrepare(video, async () => {
      if (token !== playbackToken || !props.open) return
      const insideClip =
        isSameTheaterStreamUrl(video, url) &&
        video.readyState >= 1 &&
        !needsOpeningSeek(video, item)
      if (insideClip && video.readyState >= CAN_PLAY_STATE) return
      const startAt = insideClip ? Number(video.currentTime) || start : start
      await prepareTheaterVideoStreamAtTime(video, url, startAt)
    })
    if (token !== playbackToken || !props.open || currentVideoRef.value !== video) return
    if (highlightNeedsFileDuration(item)) await settleHighlight(video, item)
    if (token !== playbackToken || !props.open || currentVideoRef.value !== video) return
    await attachReelPitch(video)
    if (token !== playbackToken || !props.open || currentVideoRef.value !== video) return
    applyMediaPrefs()
    await video.play()
    if (token !== playbackToken) return
    paused.value = false
    void prepareNeighbors(token)
  } catch {
    if (token === playbackToken) paused.value = true
  }
}

// 把目前的鄰居（下一支、上一支、再下一支…）先對好精華起點並暫停，
// 同時載入數量以 MAX_PREFETCH_CONCURRENCY 控制，避免一次塞爆連線。
async function prepareNeighbors(token) {
  if (!props.open || token !== playbackToken) return
  const currentKey = currentItem.value ? reelClipKey(currentItem.value) : ''
  const keys = clips.value.map((clip) => reelClipKey(clip))
  const desired = desiredReelKeys(keys, currentGlobalIndex.value, PREFETCH_AHEAD, PREFETCH_BEHIND)
  const jobs = []
  for (const entry of desired) {
    if (entry.key === currentKey) continue
    const id = playerForKey(poolIds, assigned, entry.key)
    const node = id ? playerNode(id) : null
    const item = clips.value[entry.index]
    if (!id || !node || !item?.avid) continue
    jobs.push({ id, node, item })
  }
  let cursor = 0
  const worker = async () => {
    while (cursor < jobs.length) {
      if (token !== playbackToken || !props.open) return
      const job = jobs[cursor]
      cursor += 1
      if (activePlayerId.value === job.id) continue
      const url = streamUrl(job.item)
      if (isSameTheaterStreamUrl(job.node, url) && job.node.readyState >= CAN_PLAY_STATE) {
        continue
      }
      const start = clipCue(job.item)
      await chainPrepare(job.node, async () => {
        if (token !== playbackToken || activePlayerId.value === job.id) return
        await prepareTheaterVideoStreamAtTime(job.node, url, start)
        await settleHighlight(job.node, job.item)
      }).catch(() => {})
    }
  }
  const lanes = Math.max(1, Math.min(MAX_PREFETCH_CONCURRENCY, jobs.length))
  await Promise.all(Array.from({ length: lanes }, () => worker()))
}

function pauseCurrent() {
  currentVideoRef.value?.pause()
  paused.value = true
}

function onVideoPlay(slot) {
  if (slot.role === 'current') paused.value = false
}

function onVideoPause(slot) {
  if (slot.role === 'current') paused.value = true
}

function onClipMetadata(slot, event) {
  if (slot.role !== 'current') return
  const video = event.currentTarget
  if (!video || !slot.item) return
  placeInClip(video, slot.item)
  onVideoTime(slot, event)
}

function onVideoTime(slot, event) {
  if (slot.role !== 'current') return
  const video = event.currentTarget
  if (!video) return
  currentSeconds.value = Number(video.currentTime) || 0
  const duration = Number(video.duration)
  if (Number.isFinite(duration) && duration > 0) durationSeconds.value = duration
  holdInsideClip(video, slot.item)
  reportLookahead(slot.item?.avid, currentSeconds.value, false, clipCue(slot.item))
}

function seekToClientX(track, clientX) {
  const video = currentVideoRef.value
  const { start, length } = clipWindow.value
  if (!video || !track || !length) return
  const rect = track.getBoundingClientRect()
  if (!rect.width) return
  const ratio = Math.min(1, Math.max(0, (clientX - rect.left) / rect.width))
  const next = start + ratio * length
  reportLookahead(currentAvid.value, next, true, clipCue(currentItem.value))
  video.currentTime = next
  currentSeconds.value = video.currentTime
}

function clearTextSelection() {
  const selection = window.getSelection?.()
  if (selection && !selection.isCollapsed) selection.removeAllRanges()
}

function onScrubPointerDown(event) {
  if (event.button !== 0) return
  event.preventDefault()
  clearTextSelection()
  const track = event.currentTarget
  scrubbing.value = true
  seekToClientX(track, event.clientX)
  track.setPointerCapture?.(event.pointerId)
  const move = (pointerEvent) => {
    if (pointerEvent.pointerId !== event.pointerId) return
    pointerEvent.preventDefault()
    clearTextSelection()
    seekToClientX(track, pointerEvent.clientX)
  }
  const end = (pointerEvent) => {
    if (pointerEvent.pointerId !== event.pointerId) return
    scrubbing.value = false
    window.removeEventListener('pointermove', move, true)
    window.removeEventListener('pointerup', end, true)
    window.removeEventListener('pointercancel', end, true)
  }
  window.addEventListener('pointermove', move, true)
  window.addEventListener('pointerup', end, true)
  window.addEventListener('pointercancel', end, true)
}

function measureStage() {
  if (!props.open) return
  const height = stageRef.value?.clientHeight
  if (height) stageHeight.value = height
}

function detachPointerListeners() {
  window.removeEventListener('pointermove', onPointerMove, true)
  window.removeEventListener('pointerup', onPointerUp, true)
  window.removeEventListener('pointercancel', onPointerUp, true)
  pointerId = null
}

function clearBoostTimer() {
  if (boostTimer != null) window.clearTimeout(boostTimer)
  boostTimer = null
}

function effectiveRate() {
  return boostHold.value || boostLocked.value ? BOOST_RATE : playbackRate.value
}

let rateRampToken = 0

function keepNativePitch(video) {
  if (video.preservesPitch !== true) video.preservesPitch = true
  if ('webkitPreservesPitch' in video && video.webkitPreservesPitch !== true) {
    video.webkitPreservesPitch = true
  }
}

function writePlaybackRate(video, rate) {
  const next = Number(rate) || 1
  if (reelPitchAttached(video)) setReelPitchPlaybackRate(video, next)
  if (Math.abs((Number(video.playbackRate) || 1) - next) <= 0.01) return
  video.playbackRate = next
}

function rampPlaybackRate(video, target, token) {
  const current = Number(video.playbackRate) || 1
  if (target <= current + 0.01) {
    writePlaybackRate(video, target)
    return
  }
  let value = current
  const tick = () => {
    if (token !== rateRampToken) return
    value = Math.min(target, Math.round((value + 0.25) * 100) / 100)
    writePlaybackRate(video, value)
    if (value + 0.01 < target) requestAnimationFrame(tick)
  }
  requestAnimationFrame(tick)
}

function applyPlaybackRate(video, rate) {
  if (!video) return
  const next = Number(rate) || 1
  const corrected = reelPitchAttached(video)
  if (!corrected) keepNativePitch(video)
  const token = ++rateRampToken
  const start = () => {
    if (token !== rateRampToken) return
    if (corrected) rampPlaybackRate(video, next, token)
    else writePlaybackRate(video, next)
  }
  if (video.seeking) {
    video.addEventListener('seeked', start, { once: true })
    return
  }
  start()
}

function applyMediaPrefs() {
  const video = currentVideoRef.value
  if (!video) return
  applyPlaybackRate(video, effectiveRate())
  if (video.muted !== muted.value) video.muted = muted.value
}

function applyBoost(rate) {
  const video = currentVideoRef.value
  if (!video) return
  resumeReelPitch()
  const run = () => {
    if (currentVideoRef.value !== video) return
    applyPlaybackRate(video, rate)
    if (rate > 1 && video.paused) video.play().catch(() => {})
  }
  if (reelPitchAttached(video)) run()
  else void attachReelPitch(video, { wait: true }).then(run)
}

function setPlaybackRate(rate) {
  playbackRate.value = rate
  boostHold.value = false
  boostLocked.value = false
  boostLockProgress.value = 0
  resumeReelPitch()
  const video = currentVideoRef.value
  if (!video || reelPitchAttached(video)) {
    applyMediaPrefs()
    return
  }
  void attachReelPitch(video, { wait: true }).then(() => {
    if (playbackRate.value !== rate || currentVideoRef.value !== video) return
    applyMediaPrefs()
  })
}

function updateBoostLock(dy) {
  const progress = Math.min(1, Math.max(0, dy / BOOST_LOCK_PX))
  boostLockProgress.value = progress
  boostLocked.value = progress >= 1
}

function cyclePlaybackRate() {
  setPlaybackRate(Math.abs(playbackRate.value - 1) < 0.01 ? 2 : 1)
}

function rateSelected(rate) {
  return Math.abs(playbackRate.value - rate) < 0.01
}

function toggleSettings() {
  settingsOpen.value = !settingsOpen.value
}

function selectClipLength(value) {
  if (settingsStore.reelHighlightSeconds === value) return
  settingsStore.reelHighlightSeconds = value
  settingsStore.saveSettings().catch(() => {
    toastStore.error('無法儲存精華長度')
  })
}

function selectTimeDisplay(value) {
  if (settingsStore.reelTimeDisplay === value) return
  settingsStore.reelTimeDisplay = value
  settingsStore.saveSettings().catch(() => {
    toastStore.error('無法儲存時間顯示')
  })
}

function selectFeedSource(value) {
  if (settingsStore.reelFeedSource === value) return
  settingsStore.reelFeedSource = value
  settingsStore.saveSettings().catch(() => {
    toastStore.error('無法儲存播放來源')
  })
}

function toggleAutoAdvance() {
  settingsStore.reelAutoAdvance = !settingsStore.reelAutoAdvance
  settingsStore.saveSettings().catch(() => {
    toastStore.error('無法儲存自動前進')
  })
}

function toggleMuted() {
  muted.value = !muted.value
  if (!muted.value && currentVideoRef.value) currentVideoRef.value.volume = 1
  applyMediaPrefs()
}

function syncExpanded() {
  const root = reelRootRef.value
  const video = currentVideoRef.value
  expanded.value = Boolean(
    (root && (document.fullscreenElement === root || document.webkitFullscreenElement === root)) ||
    video?.webkitDisplayingFullscreen
  )
}

async function enlarge() {
  const root = reelRootRef.value
  const video = currentVideoRef.value
  if (root?.requestFullscreen) {
    try {
      await root.requestFullscreen()
      syncExpanded()
      return
    } catch {
      /* iPhone 只允許影片元素進入全螢幕 */
    }
  }
  if (video?.webkitEnterFullscreen) video.webkitEnterFullscreen()
  syncExpanded()
}

function startBoostHold() {
  boostTimer = null
  boostGesture = true
  if (boostLocked.value) {
    boostLocked.value = false
    boostHold.value = false
    boostLockProgress.value = 0
    unlockGesture = true
    applyBoost(1)
    return
  }
  boostHold.value = true
  applyBoost(BOOST_RATE)
}

function onPointerDown(event) {
  if (event.button !== 0 || animating.value || !total.value) return
  warmReelPitch()
  const target = event.target
  if (
    target instanceof Element &&
    target.closest('[data-reel-transport], [data-reel-caption], a, button')
  ) {
    return
  }
  pointerId = event.pointerId
  startX = event.clientX
  startY = event.clientY
  gestureLock = ''
  boostGesture = false
  unlockGesture = false
  prefetchArmed = false
  clearBoostTimer()
  boostTimer = window.setTimeout(startBoostHold, BOOST_HOLD_MS)
  window.addEventListener('pointermove', onPointerMove, true)
  window.addEventListener('pointerup', onPointerUp, true)
  window.addEventListener('pointercancel', onPointerUp, true)
}

function onPointerMove(event) {
  if (event.pointerId !== pointerId) return
  const dx = event.clientX - startX
  const dy = event.clientY - startY
  if (boostGesture) {
    event.preventDefault()
    clearTextSelection()
    if (!unlockGesture) updateBoostLock(dy)
    return
  }
  if (!gestureLock) {
    if (Math.abs(dx) < SWIPE_ARM_PX && Math.abs(dy) < SWIPE_ARM_PX) return
    clearBoostTimer()
    gestureLock = Math.abs(dy) > Math.abs(dx) ? 'y' : 'x'
  }
  if (gestureLock === 'y' && !prefetchArmed) {
    // 一偵測到垂直手勢就先把鄰居的串流叫起來，不必等放開手指
    prefetchArmed = true
    void prepareNeighbors(playbackToken)
  }
  if (gestureLock !== 'y' || Math.abs(dy) < SWIPE_COMMIT_PX) return
  event.preventDefault()
  clearTextSelection()
  dragPx.value = clampDrag(dy)
}

function clampDrag(dy) {
  const atStart = currentGlobalIndex.value <= 0
  const atEnd = currentGlobalIndex.value >= total.value - 1
  if (dy > 0 && atStart) return dy * 0.35
  if (dy < 0 && atEnd) return dy * 0.35
  return dy
}

function onPointerUp(event) {
  if (event.pointerId !== pointerId) return
  const dy = dragPx.value
  const vertical = gestureLock === 'y'
  const moved = Math.hypot(event.clientX - startX, event.clientY - startY)
  const wasBoost = boostGesture
  clearBoostTimer()
  detachPointerListeners()
  if (wasBoost) {
    boostHold.value = false
    if (!boostLocked.value) {
      boostLockProgress.value = 0
      applyMediaPrefs()
    }
    dragPx.value = 0
    return
  }
  if (!vertical) {
    dragPx.value = 0
    if (moved < SWIPE_ARM_PX) onQuietTap()
    return
  }
  const height = stageHeight.value || 1
  const goNext = dy <= -SWIPE_COMMIT_PX && currentGlobalIndex.value < total.value - 1
  const goPrev = dy >= SWIPE_COMMIT_PX && currentGlobalIndex.value > 0
  if (goNext) animateBy(-height, 1)
  else if (goPrev) animateBy(height, -1)
  else animateBy(0, 0)
}

function settleSwipe(delta) {
  if (delta) {
    setCaptionOpen(false, false)
    currentVideoRef.value?.pause()
  }
  animating.value = false
  if (delta) currentGlobalIndex.value += delta
  dragPx.value = 0
}

function animateBy(target, delta) {
  const track = trackRef.value
  const from = dragPx.value
  if (!track || target === from) {
    settleSwipe(delta)
    return
  }
  let settled = false
  const finish = () => {
    if (settled) return
    settled = true
    track.removeEventListener('transitionend', onEnd)
    settleSwipe(delta)
  }
  const onEnd = (event) => {
    if (event.target !== track || event.propertyName !== 'transform') return
    finish()
  }
  animating.value = true
  void nextTick(() => {
    dragPx.value = target
    track.addEventListener('transitionend', onEnd)
    window.setTimeout(finish, 400)
  })
}

let wheelAccum = 0
let wheelLockedUntil = 0

function wheelDistance(event) {
  const line = 16
  const page = stageHeight.value || 1
  const scale = event.deltaMode === 1 ? line : event.deltaMode === 2 ? page : 1
  return event.deltaY * scale
}

function onWheel(event) {
  if (!props.open || settingsOpen.value || animating.value || !total.value) return
  if (Math.abs(event.deltaX) > Math.abs(event.deltaY)) return
  const now = performance.now()
  if (now < wheelLockedUntil) return
  wheelAccum += wheelDistance(event)
  if (Math.abs(wheelAccum) < WHEEL_COMMIT_PX) return
  const downward = wheelAccum > 0
  wheelAccum = 0
  const height = stageHeight.value || 1
  const goNext = downward && currentGlobalIndex.value < total.value - 1
  const goPrev = !downward && currentGlobalIndex.value > 0
  if (!goNext && !goPrev) return
  wheelLockedUntil = now + WHEEL_LOCK_MS
  void prepareNeighbors(playbackToken)
  animateBy(goNext ? -height : height, goNext ? 1 : -1)
}

function closeReel() {
  currentVideoRef.value?.pause()
  chromeHidden.value = false
  queue.closeTheater()
}

let playbackToggleAt = 0
let lastQuietTapAt = 0
let quietTapTimer = 0

function onQuietTap() {
  const now = performance.now()
  if (now - lastQuietTapAt <= DOUBLE_TAP_MS) {
    window.clearTimeout(quietTapTimer)
    quietTapTimer = 0
    lastQuietTapAt = 0
    if (captionExpanded.value) setCaptionOpen(false, false)
    chromeHidden.value = !chromeHidden.value
    return
  }
  lastQuietTapAt = now
  window.clearTimeout(quietTapTimer)
  quietTapTimer = window.setTimeout(() => {
    quietTapTimer = 0
    lastQuietTapAt = 0
    if (captionExpanded.value) setCaptionOpen(false)
    else togglePlayback()
  }, DOUBLE_TAP_MS)
}

function warmReelPitch() {
  resumeReelPitch()
  void attachReelPitch(currentVideoRef.value, { wait: true })
}

function togglePlayback() {
  const now = performance.now()
  if (now - playbackToggleAt < 400) return
  playbackToggleAt = now
  if (!paused.value) {
    pauseCurrent()
    return
  }
  warmReelPitch()
  void playCurrent()
}

watch(
  () => {
    const item = currentItem.value
    return item?.avid
      ? `${item.queueId || ''}:${item.avid}:${item.clipStart}:${item.clipIndex ?? 0}`
      : ''
  },
  (key, previous) => {
    orderedAdvanceLock = false
    currentSeconds.value = Number(currentItem.value?.clipStart) || 0
    durationSeconds.value = Number(currentItem.value?.duration) || 0
    releasePassedLookahead()
    if (props.open && key !== previous) void playCurrent()
  }
)

watch(clipSeconds, () => {
  if (queue.orderedQueuePlayback) return
  clips.value = []
  feedReady.value = false
  currentGlobalIndex.value = 0
  void loadInitial()
})

watch(
  () => settingsStore.reelFeedSource,
  () => {
    if (queue.orderedQueuePlayback) return
    loadedSource = ''
    clips.value = []
    feedReady.value = false
    currentGlobalIndex.value = 0
    void loadInitial()
  }
)

watch(
  () => props.open,
  (isOpen) => {
    if (!isOpen) {
      settingsOpen.value = false
      wheelAccum = 0
      wheelLockedUntil = 0
      playbackToken += 1
      orderedAdvanceLock = false
      pauseCurrent()
      for (const id of poolIds) releasePlayer(id)
      clearLookaheadTimers()
      return
    }
    const mode = queue.orderedQueuePlayback ? 'ordered' : 'feed'
    const source = queue.orderedQueuePlayback ? 'ordered' : feedSource()
    const start =
      mode === 'ordered' || loadedMode !== mode || loadedSource !== source
        ? loadInitial()
        : Promise.resolve()
    void start.then(() => {
      if (!props.open) return
      void nextTick(() => {
        measureStage()
        void playCurrent()
      })
    })
  }
)

onMounted(() => {
  measureStage()
  if (stageRef.value && typeof ResizeObserver !== 'undefined') {
    resizeObserver = new ResizeObserver(() => measureStage())
    resizeObserver.observe(stageRef.value)
  }
  document.addEventListener('fullscreenchange', syncExpanded)
  document.addEventListener('webkitfullscreenchange', syncExpanded)
  void loadInitial()
})

onBeforeUnmount(() => {
  loadGeneration += 1
  playbackToken += 1
  cancelFeedIdle()
  clearBoostTimer()
  window.clearTimeout(quietTapTimer)
  rateRampToken += 1
  clearBookmarkTimer()
  detachPointerListeners()
  resizeObserver?.disconnect()
  document.removeEventListener('fullscreenchange', syncExpanded)
  document.removeEventListener('webkitfullscreenchange', syncExpanded)
  clearLookaheadTimers()
  if (currentVideoRef.value) {
    currentVideoRef.value.playbackRate = 1
    currentVideoRef.value.pause()
  }
  for (const id of poolIds) releasePlayer(id)
})
</script>

<template>
  <div
    ref="reelRootRef"
    class="reel-root flex flex-col bg-black"
    :class="open ? 'fixed inset-0 z-[100]' : 'reel-preload'"
    :role="open ? 'dialog' : undefined"
    :aria-modal="open ? 'true' : undefined"
    :aria-hidden="open ? undefined : 'true'"
    :inert="open ? undefined : true"
    aria-label="隨機播放"
    @selectstart.prevent
    @wheel.prevent="onWheel"
  >
    <div class="reel-frame relative flex h-full min-h-0 w-full flex-col">
      <header
        v-show="open"
        class="reel-chrome pointer-events-none absolute inset-x-0 top-0 z-40 flex items-start justify-between px-3 pt-[max(0.75rem,env(safe-area-inset-top))] text-white transition-opacity duration-200 ease-out"
        :class="scrubbing || chromeHidden ? 'opacity-0' : 'opacity-100'"
      >
        <button
          type="button"
          class="inline-flex h-12 w-12 items-center justify-center rounded-full bg-black/60 text-white transition-colors duration-200"
          :class="scrubbing || chromeHidden ? 'pointer-events-none' : 'pointer-events-auto'"
          aria-label="關閉劇院模式"
          @click="closeReel"
        >
          <svg
            class="h-7 w-7"
            fill="none"
            stroke="currentColor"
            viewBox="0 0 24 24"
            aria-hidden="true"
          >
            <path
              stroke-linecap="round"
              stroke-linejoin="round"
              stroke-width="2"
              d="M15 19l-7-7 7-7"
            />
          </svg>
        </button>
        <div
          v-if="boostHold || boostLocked"
          class="pointer-events-none absolute left-1/2 top-[max(0.75rem,env(safe-area-inset-top))] inline-flex h-12 -translate-x-1/2 items-center gap-1.5 rounded-full bg-black/60 px-4 text-base font-semibold text-white"
        >
          <span
            v-if="boostHold"
            class="relative inline-flex h-6 w-6 shrink-0 items-center justify-center"
            aria-hidden="true"
          >
            <svg class="absolute inset-0 h-6 w-6 -rotate-90" viewBox="0 0 24 24">
              <circle
                cx="12"
                cy="12"
                r="10"
                fill="none"
                stroke="currentColor"
                stroke-width="2"
                class="opacity-35"
              />
              <circle
                cx="12"
                cy="12"
                r="10"
                fill="none"
                stroke="currentColor"
                stroke-width="2"
                stroke-linecap="round"
                :stroke-dasharray="LOCK_RING_LENGTH"
                :stroke-dashoffset="LOCK_RING_LENGTH * (1 - boostLockProgress)"
              />
            </svg>
            <svg class="h-3.5 w-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path
                stroke-linecap="round"
                stroke-linejoin="round"
                stroke-width="2"
                d="M8 11V8a4 4 0 118 0v3m-9 0h10a1 1 0 011 1v7a1 1 0 01-1 1H7a1 1 0 01-1-1v-7a1 1 0 011-1z"
              />
            </svg>
          </span>
          <svg
            v-else-if="boostLocked"
            class="h-5 w-5"
            fill="none"
            stroke="currentColor"
            viewBox="0 0 24 24"
            aria-hidden="true"
          >
            <path
              stroke-linecap="round"
              stroke-linejoin="round"
              stroke-width="2"
              d="M8 11V8a4 4 0 118 0v3m-9 0h10a1 1 0 011 1v7a1 1 0 01-1 1H7a1 1 0 01-1-1v-7a1 1 0 011-1z"
            />
          </svg>
          2x
        </div>
        <div class="flex items-center gap-3">
          <button
            type="button"
            class="inline-flex h-12 w-12 items-center justify-center rounded-full bg-black/60 text-white transition-colors duration-200"
            :class="scrubbing || chromeHidden ? 'pointer-events-none' : 'pointer-events-auto'"
            aria-label="設定"
            :aria-expanded="settingsOpen ? 'true' : 'false'"
            @click="toggleSettings"
          >
            <svg
              class="h-7 w-7"
              fill="none"
              stroke="currentColor"
              viewBox="0 0 24 24"
              aria-hidden="true"
            >
              <path
                stroke-linecap="round"
                stroke-linejoin="round"
                stroke-width="2"
                d="M10.325 4.317c.426-1.756 2.924-1.756 3.35 0a1.724 1.724 0 002.573 1.066c1.543-.94 3.31.826 2.37 2.37a1.724 1.724 0 001.065 2.572c1.756.426 1.756 2.924 0 3.35a1.724 1.724 0 00-1.066 2.573c.94 1.543-.826 3.31-2.37 2.37a1.724 1.724 0 00-2.572 1.065c-.426 1.756-2.924 1.756-3.35 0a1.724 1.724 0 00-2.573-1.066c-1.543.94-3.31-.826-2.37-2.37a1.724 1.724 0 00-1.065-2.572c-1.756-.426-1.756-2.924 0-3.35a1.724 1.724 0 001.066-2.573c-.94-1.543.826-3.31 2.37-2.37.996.608 2.296.07 2.572-1.065z"
              />
              <path
                stroke-linecap="round"
                stroke-linejoin="round"
                stroke-width="2"
                d="M15 12a3 3 0 11-6 0 3 3 0 016 0z"
              />
            </svg>
          </button>
          <RouterLink
            v-if="currentItem?.avid"
            :to="{ name: 'ResourceDetail', params: { avid: currentItem.avid } }"
            class="inline-flex h-12 w-12 items-center justify-center rounded-full bg-black/60 text-white transition-colors duration-200"
            :class="scrubbing || chromeHidden ? 'pointer-events-none' : 'pointer-events-auto'"
            aria-label="詳情"
            @click="closeReel()"
          >
            <svg
              class="h-7 w-7"
              fill="none"
              stroke="currentColor"
              viewBox="0 0 24 24"
              aria-hidden="true"
            >
              <path
                stroke-linecap="round"
                stroke-linejoin="round"
                stroke-width="2"
                d="M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z"
              />
            </svg>
          </RouterLink>
        </div>
      </header>

      <div
        ref="stageRef"
        class="relative min-h-0 flex-1 overflow-hidden bg-black"
        @pointerdown.capture="onPointerDown"
      >
        <Transition name="reel-slide">
          <p v-if="!feedReady" key="loading" class="reel-status text-white">載入已下載影片…</p>
          <p v-else-if="feedError" key="error" class="reel-status text-white">{{ feedError }}</p>
          <p v-else-if="!total" key="empty" class="reel-status text-white">目前沒有已下載的影片</p>
        </Transition>
        <div
          v-if="feedReady && !feedError && total"
          ref="trackRef"
          class="absolute inset-x-0 top-0 will-change-transform"
          :style="trackStyle"
        >
          <ReelStreamVideo
            v-for="id in poolIds"
            v-show="open && assigned[id]"
            :key="id"
            :ref="(inst) => setPlayerRef(id, inst)"
            class="reel-video absolute inset-x-0 z-[1] w-full bg-black object-contain"
            :style="playerStyle[id]"
            :data-reel-current="activePlayerId === id ? 'true' : undefined"
            :data-reel-role="id"
            preload="auto"
            playsinline
            :muted="!open || muted"
            @play="onPlayerPlay(id)"
            @pause="onPlayerPause(id)"
            @timeupdate="onPlayerTime(id, $event)"
            @loadedmetadata="onPlayerMetadata(id, $event)"
          />
          <section
            v-for="slot in visibleSlots"
            :key="slot.key"
            class="relative w-full overflow-hidden"
            :style="{ height: `${stageHeight}px` }"
          >
            <Transition name="reel-slide">
              <p
                v-if="slot.role === 'current' && !currentItem?.avid"
                key="slot-loading"
                class="reel-status gap-3 text-white"
              >
                <span>載入中…</span>
              </p>
            </Transition>
          </section>
        </div>
        <div
          v-if="currentItem?.avid"
          v-show="open"
          class="pointer-events-none absolute inset-x-0 bottom-0 z-30 h-48 bg-gradient-to-t from-black/80 via-black/45 to-transparent transition-opacity duration-200 ease-out"
          :class="chromeHidden ? 'opacity-0' : 'opacity-100'"
        />
        <div
          v-if="currentItem?.avid"
          v-show="open"
          class="pointer-events-none absolute inset-0 z-30 overflow-hidden transition-opacity duration-200 ease-out"
          :class="[
            scrubbing || chromeHidden ? 'opacity-0' : 'opacity-100',
            chromeHidden ? '[&_*]:!pointer-events-none' : '',
          ]"
        >
          <div
            data-reel-caption
            class="absolute inset-0 bg-black/55 transition-opacity duration-500 ease-out"
            :class="
              captionExpanded ? 'pointer-events-auto opacity-100' : 'pointer-events-none opacity-0'
            "
            @pointerup.stop="setCaptionOpen(false)"
          />
          <div
            v-for="layer in captionLayers"
            :key="layer.key"
            class="reel-caption-layer"
            :style="{
              transform: `translate3d(0, ${layer.offset}, 0)`,
              transition: animating ? 'transform 280ms ease' : 'none',
            }"
            :aria-hidden="layer.hidden ? 'true' : 'false'"
          >
            <div class="flex items-end gap-3">
              <div class="min-w-0 flex-1">
                <button
                  v-if="layer.actors.length"
                  type="button"
                  data-reel-caption
                  class="pointer-events-auto mb-2 flex w-full items-center gap-2.5 bg-transparent p-0 text-left text-white"
                  :class="layer.flow ? '' : 'pointer-events-none'"
                  :aria-label="layer.actorLabel"
                  @pointerdown.stop
                  @pointerup.stop="layer.flow && openReelActor(layer.actors[0])"
                  @click.stop
                >
                  <span class="flex shrink-0 items-center">
                    <span
                      v-for="(actor, actorIndex) in layer.actors"
                      :key="actor.id"
                      class="relative h-10 w-10 overflow-hidden rounded-full bg-white/15 ring-2 ring-black"
                      :class="actorIndex ? '-ml-3' : ''"
                      :style="{ zIndex: layer.actors.length - actorIndex }"
                    >
                      <img
                        v-if="actor.avatarUrl"
                        :src="actor.avatarUrl"
                        alt=""
                        class="h-full w-full object-cover"
                        @error="markActorAvatarBroken(actor)"
                      />
                      <span
                        v-else
                        class="flex h-full w-full items-center justify-center text-sm font-semibold text-white"
                      >
                        {{ actor.initial }}
                      </span>
                    </span>
                  </span>
                  <span class="min-w-0 truncate text-sm font-semibold">{{ layer.actorLabel }}</span>
                </button>
                <div
                  class="reel-caption-reveal"
                  :style="
                    layer.flow && captionMaxHeight
                      ? {
                          height: captionMaxHeight,
                          transition: captionTransition ? undefined : 'none',
                        }
                      : undefined
                  "
                  :ref="(el) => layer.flow && setCaptionNode(el)"
                >
                  <button
                    type="button"
                    data-reel-caption
                    class="reel-caption pointer-events-auto m-0 w-full touch-manipulation bg-transparent p-0 text-left text-base font-semibold text-white"
                    :aria-expanded="layer.flow ? (captionExpanded ? 'true' : 'false') : undefined"
                    :aria-label="layer.flow && captionExpanded ? '收合標題' : '展開標題'"
                    @pointerdown.stop
                    @pointerup.stop="onCaptionPointerUp($event, layer.flow)"
                    @click.stop
                  >
                    {{ layer.title }}
                  </button>
                </div>
              </div>
              <button
                v-if="layer.flow"
                type="button"
                class="reel-bookmark pointer-events-auto inline-flex h-12 w-12 shrink-0 items-center justify-center"
                :class="[
                  currentFavorite ? 'text-[var(--reel-like)]' : 'text-white',
                  { 'is-pressed': likePressed, 'is-pop': likePop },
                ]"
                :aria-label="currentFavorite ? '取消喜愛' : '標為喜愛'"
                :aria-pressed="currentFavorite ? 'true' : 'false'"
                :aria-disabled="favoriteSaving ? 'true' : 'false'"
                @pointerdown.stop="onLikePointerDown"
                @pointerup.stop="onLikePointerUp"
                @pointerleave="onLikePointerCancel"
                @pointercancel.stop="onLikePointerCancel"
                @click.stop
                @contextmenu.prevent
              >
                <svg
                  class="reel-bookmark-icon h-7 w-7"
                  viewBox="0 0 24 24"
                  aria-hidden="true"
                  @animationend="likePop = false"
                >
                  <path
                    stroke="currentColor"
                    :fill="currentFavorite ? 'currentColor' : 'none'"
                    stroke-linecap="round"
                    stroke-linejoin="round"
                    stroke-width="2"
                    d="M4.318 6.318a4.5 4.5 0 000 6.364L12 20.364l7.682-7.682a4.5 4.5 0 00-6.364-6.364L12 7.636l-1.318-1.318a4.5 4.5 0 00-6.364 0z"
                  />
                </svg>
              </button>
              <span v-else class="inline-block h-12 w-12 shrink-0" aria-hidden="true" />
              <button
                v-if="layer.flow"
                type="button"
                class="reel-bookmark pointer-events-auto inline-flex h-12 w-12 shrink-0 items-center justify-center"
                :class="[
                  clipSaved ? 'text-[var(--reel-save)]' : 'text-white',
                  { 'is-pressed': bookmarkPressed, 'is-pop': bookmarkPop },
                ]"
                :aria-label="clipSaved ? '已收藏這段精華' : '加入默認收藏'"
                :aria-pressed="clipSaved ? 'true' : 'false'"
                :aria-disabled="bookmarkSaving ? 'true' : 'false'"
                @pointerdown.stop="onBookmarkPointerDown"
                @pointermove.stop="onBookmarkPointerMove"
                @pointerup.stop="onBookmarkPointerUp"
                @pointercancel.stop="onBookmarkPointerCancel"
                @click.stop="onBookmarkClick"
                @contextmenu.prevent
              >
                <svg
                  class="reel-bookmark-icon h-7 w-7"
                  viewBox="0 0 24 24"
                  aria-hidden="true"
                  @animationend="bookmarkPop = false"
                >
                  <path
                    stroke="currentColor"
                    :fill="clipSaved ? 'currentColor' : 'none'"
                    stroke-linecap="round"
                    stroke-linejoin="round"
                    stroke-width="2"
                    d="M5 5a2 2 0 012-2h10a2 2 0 012 2v16l-7-3.5L5 21V5z"
                  />
                </svg>
              </button>
              <span v-else class="inline-block h-12 w-12 shrink-0" aria-hidden="true" />
            </div>
          </div>
        </div>
        <div
          v-if="currentItem?.avid"
          v-show="open"
          class="reel-chrome pointer-events-none absolute inset-x-0 bottom-0 z-40 pb-[max(0.5rem,env(safe-area-inset-bottom))] text-white transition-opacity duration-200 ease-out"
          :class="chromeHidden ? 'opacity-0' : 'opacity-100'"
        >
          <div
            data-reel-transport
            :class="chromeHidden ? 'pointer-events-none' : 'pointer-events-auto'"
            @pointerdown.stop
          >
            <div class="relative">
              <p
                class="pointer-events-none absolute inset-x-4 bottom-full mb-3 text-center text-2xl font-semibold tabular-nums text-white transition-opacity duration-300 ease-out"
                :class="scrubbing ? 'opacity-100' : 'opacity-0'"
                :aria-hidden="scrubbing ? 'false' : 'true'"
              >
                {{ formattedScrubCurrent }} / {{ formattedScrubDuration }}
              </p>
              <div
                class="relative h-7 cursor-pointer touch-none"
                role="slider"
                aria-label="播放進度"
                :aria-valuemin="0"
                :aria-valuemax="Math.floor(clipWindow.length)"
                :aria-valuenow="Math.floor(Math.max(0, currentSeconds - clipWindow.start))"
                tabindex="0"
                @pointerdown="onScrubPointerDown"
              >
                <div
                  class="absolute inset-x-0 top-1/2 -translate-y-1/2 rounded-full bg-white/35 transition-all duration-200"
                  :class="scrubbing ? 'h-2' : 'h-0.5'"
                >
                  <span
                    class="absolute inset-y-0 left-0 rounded-full bg-white"
                    :style="{ width: `${progressRatio * 100}%` }"
                  />
                </div>
              </div>
            </div>
            <div class="flex items-center justify-between px-5 pb-1 pt-2">
              <button
                type="button"
                class="relative inline-flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden text-white"
                :aria-label="paused ? '播放' : '暫停'"
                @pointerup.stop="togglePlayback"
              >
                <Transition :name="playbackSlide">
                  <svg
                    v-if="paused"
                    key="play"
                    class="h-8 w-8"
                    fill="currentColor"
                    viewBox="0 0 24 24"
                    aria-hidden="true"
                  >
                    <path d="M8 5v14l11-7z" />
                  </svg>
                  <svg
                    v-else
                    key="pause"
                    class="h-8 w-8"
                    fill="currentColor"
                    viewBox="0 0 24 24"
                    aria-hidden="true"
                  >
                    <path d="M7 5h4v14H7zm6 0h4v14h-4z" />
                  </svg>
                </Transition>
              </button>
              <span class="text-lg tabular-nums text-white/80">{{ formattedPlayhead }}</span>
              <button
                type="button"
                class="relative inline-flex h-12 min-w-12 items-center justify-center overflow-hidden text-2xl font-bold tracking-tight text-white"
                :aria-label="`播放速度 ${speedLabel}`"
                @pointerdown.stop="warmReelPitch"
                @pointerup.stop="cyclePlaybackRate"
              >
                <Transition :name="rateSlide">
                  <span :key="speedLabel">{{ speedLabel }}</span>
                </Transition>
              </button>
              <button
                type="button"
                class="relative inline-flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden text-white"
                :aria-label="muted ? '開啟聲音' : '關閉聲音'"
                @pointerup.stop="toggleMuted"
              >
                <Transition :name="muteSlide">
                  <svg
                    v-if="muted"
                    key="muted"
                    class="h-7 w-7"
                    fill="currentColor"
                    viewBox="0 0 24 24"
                    aria-hidden="true"
                  >
                    <path d="M4 9v6h4l5 4V5L8 9H4z" />
                    <path
                      fill="none"
                      stroke="currentColor"
                      stroke-width="2"
                      stroke-linecap="round"
                      d="M16 10l5 5M21 10l-5 5"
                    />
                  </svg>
                  <svg
                    v-else
                    key="sound"
                    class="h-7 w-7"
                    fill="currentColor"
                    viewBox="0 0 24 24"
                    aria-hidden="true"
                  >
                    <path d="M4 9v6h4l5 4V5L8 9H4z" />
                    <path
                      fill="none"
                      stroke="currentColor"
                      stroke-width="2"
                      stroke-linecap="round"
                      d="M16 9a4 4 0 010 6M18.5 6.5a7 7 0 010 11"
                    />
                  </svg>
                </Transition>
              </button>
              <button
                type="button"
                class="inline-flex h-12 w-12 shrink-0 items-center justify-center text-white"
                aria-label="放大"
                :aria-pressed="expanded ? 'true' : 'false'"
                @pointerup.stop="enlarge"
              >
                <svg
                  class="h-7 w-7"
                  fill="none"
                  stroke="currentColor"
                  viewBox="0 0 24 24"
                  aria-hidden="true"
                >
                  <path
                    stroke-linecap="round"
                    stroke-linejoin="round"
                    stroke-width="2"
                    d="M8 4H4v4M16 4h4v4M8 20H4v-4M16 20h4v-4"
                  />
                </svg>
              </button>
            </div>
          </div>
        </div>
      </div>
      <Transition name="reel-sheet">
        <div
          v-if="open && settingsOpen"
          class="absolute inset-0 z-[90] flex items-end justify-center bg-black/45 px-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]"
          @pointerdown.stop
          @click.self="settingsOpen = false"
        >
          <section
            class="w-full max-w-md rounded-[1.75rem] bg-white px-4 py-4 text-black shadow-lg"
            aria-label="播放設定"
            @click.stop
          >
            <p class="m-0 mb-2 text-sm font-medium text-black">播放來源</p>
            <div class="flex rounded-full bg-black/5 p-1" role="radiogroup" aria-label="播放來源">
              <button
                v-for="option in FEED_SOURCE_OPTIONS"
                :key="option.value"
                type="button"
                class="min-w-0 flex-1 rounded-full px-1 py-2 text-sm font-semibold transition-colors duration-200"
                :class="
                  settingsStore.reelFeedSource === option.value
                    ? 'bg-white text-black shadow-md'
                    : 'text-black/70'
                "
                role="radio"
                :aria-checked="settingsStore.reelFeedSource === option.value ? 'true' : 'false'"
                @click="selectFeedSource(option.value)"
              >
                {{ option.label }}
              </button>
            </div>
            <div class="mt-4 flex rounded-full bg-black/5 p-1" role="radiogroup" aria-label="倍速">
              <button
                v-for="rate in PLAYBACK_RATES"
                :key="rate"
                type="button"
                class="min-w-0 flex-1 rounded-full px-1 py-2 text-sm font-semibold transition-colors duration-200"
                :class="rateSelected(rate) ? 'bg-white text-black shadow-md' : 'text-black/70'"
                role="radio"
                :aria-checked="rateSelected(rate) ? 'true' : 'false'"
                @click="setPlaybackRate(rate)"
              >
                {{ rate }}x
              </button>
            </div>
            <p class="m-0 mb-2 mt-4 text-sm font-medium text-black">精華長度</p>
            <div class="flex rounded-full bg-black/5 p-1" role="radiogroup" aria-label="精華長度">
              <button
                v-for="option in CLIP_LENGTH_OPTIONS"
                :key="option.value"
                type="button"
                class="min-w-0 flex-1 rounded-full px-0.5 py-2 text-xs font-semibold transition-colors duration-200"
                :class="
                  settingsStore.reelHighlightSeconds === option.value
                    ? 'bg-white text-black shadow-md'
                    : 'text-black/70'
                "
                role="radio"
                :aria-checked="
                  settingsStore.reelHighlightSeconds === option.value ? 'true' : 'false'
                "
                @click="selectClipLength(option.value)"
              >
                {{ option.label }}
              </button>
            </div>
            <button
              type="button"
              class="mt-4 flex w-full items-center justify-between bg-transparent p-0 text-left"
              role="switch"
              :aria-checked="settingsStore.reelAutoAdvance ? 'true' : 'false'"
              @click="toggleAutoAdvance"
            >
              <span class="inline-flex items-center gap-3 text-base font-medium text-black">
                <svg
                  class="h-6 w-6"
                  fill="none"
                  stroke="currentColor"
                  viewBox="0 0 24 24"
                  aria-hidden="true"
                >
                  <path
                    stroke-linecap="round"
                    stroke-linejoin="round"
                    stroke-width="2"
                    d="M14.752 11.168l-3.197-2.132A1 1 0 0010 9.87v4.263a1 1 0 001.555.832l3.197-2.132a1 1 0 000-1.664z"
                  />
                  <path
                    stroke-linecap="round"
                    stroke-linejoin="round"
                    stroke-width="2"
                    d="M21 12a9 9 0 11-18 0 9 9 0 0118 0z"
                  />
                </svg>
                自動前進
              </span>
              <span
                class="relative h-7 w-12 shrink-0 rounded-full transition-colors duration-200"
                :class="
                  settingsStore.reelAutoAdvance ? 'bg-[var(--accent-success)]' : 'bg-black/15'
                "
              >
                <span
                  class="absolute top-0.5 h-6 w-6 rounded-full bg-white shadow-md transition-transform duration-200"
                  :class="settingsStore.reelAutoAdvance ? 'translate-x-5' : 'translate-x-0.5'"
                />
              </span>
            </button>
            <p class="m-0 mb-2 mt-4 text-sm font-medium text-black">時間顯示</p>
            <div class="flex rounded-full bg-black/5 p-1" role="radiogroup" aria-label="時間顯示">
              <button
                type="button"
                class="min-w-0 flex-1 rounded-full px-1 py-2 text-sm font-semibold transition-colors duration-200"
                :class="
                  settingsStore.reelTimeDisplay === 'elapsed'
                    ? 'bg-white text-black shadow-md'
                    : 'text-black/70'
                "
                role="radio"
                :aria-checked="settingsStore.reelTimeDisplay === 'elapsed' ? 'true' : 'false'"
                @click="selectTimeDisplay('elapsed')"
              >
                已播
              </button>
              <button
                type="button"
                class="min-w-0 flex-1 rounded-full px-1 py-2 text-sm font-semibold transition-colors duration-200"
                :class="
                  settingsStore.reelTimeDisplay === 'remaining'
                    ? 'bg-white text-black shadow-md'
                    : 'text-black/70'
                "
                role="radio"
                :aria-checked="settingsStore.reelTimeDisplay === 'remaining' ? 'true' : 'false'"
                @click="selectTimeDisplay('remaining')"
              >
                剩餘
              </button>
            </div>
          </section>
        </div>
      </Transition>
      <ReelClipCollectionSheet
        :open="collectionSheetOpen"
        :avid="currentItem?.avid || ''"
        :clip-start="savedClip?.clipStart ?? 0"
        :clip-end="savedClip?.clipEnd ?? 0"
        @close="collectionSheetOpen = false"
        @membership="onClipMembership"
      />
    </div>
  </div>
</template>

<style>
.reel-root {
  touch-action: none;
}

.reel-preload {
  position: fixed;
  right: 0;
  bottom: 0;
  z-index: 0;
  width: 8px;
  height: 8px;
  overflow: hidden;
  opacity: 0.02;
  pointer-events: none;
}

.reel-root,
.reel-root * {
  -webkit-user-select: none;
  user-select: none;
  -webkit-touch-callout: none;
}

.reel-video {
  pointer-events: none;
  object-position: center 38%;
}

.reel-chrome {
  transform: translateZ(0);
}

.reel-bookmark {
  position: relative;
  -webkit-tap-highlight-color: transparent;
  touch-action: manipulation;
}

.reel-bookmark-icon {
  transform: scale(1);
  transform-origin: center;
  transition: transform 160ms cubic-bezier(0.2, 0.8, 0.2, 1);
}

.reel-bookmark.is-pressed .reel-bookmark-icon {
  transform: scale(0.82);
  transition-duration: 90ms;
}

.reel-bookmark.is-pop .reel-bookmark-icon {
  animation: reel-bookmark-pop 420ms cubic-bezier(0.22, 1.45, 0.36, 1);
}

@keyframes reel-bookmark-pop {
  0% {
    transform: scale(0.82);
  }
  42% {
    transform: scale(1.28);
  }
  68% {
    transform: scale(0.94);
  }
  100% {
    transform: scale(1);
  }
}

.reel-caption-layer {
  position: absolute;
  right: 0;
  left: 0;
  z-index: 1;
  bottom: calc(5.5rem + max(0.5rem, env(safe-area-inset-bottom)));
  padding: 0 1rem 0.5rem;
}

.reel-caption-reveal {
  height: 2.75rem;
  overflow: hidden;
  transition: height 460ms cubic-bezier(0.16, 1, 0.3, 1);
}

.reel-caption {
  display: block;
  min-height: 0;
  border: 0;
  appearance: none;
  line-height: 1.375rem;
}

.reel-status {
  position: absolute;
  inset: 0;
  z-index: 10;
  display: flex;
  align-items: center;
  justify-content: center;
  margin: 0;
  padding-inline: 1.5rem;
  text-align: center;
  font-size: 1rem;
  font-weight: 500;
}

.reel-slide-enter-active,
.reel-slide-leave-active,
.reel-up-enter-active,
.reel-up-leave-active,
.reel-down-enter-active,
.reel-down-leave-active {
  transition: transform 280ms ease;
}

.reel-slide-enter-from,
.reel-up-enter-from {
  transform: translate3d(0, 100%, 0);
}

.reel-slide-leave-to,
.reel-up-leave-to {
  transform: translate3d(0, -100%, 0);
}

.reel-down-enter-from {
  transform: translate3d(0, -100%, 0);
}

.reel-down-leave-to {
  transform: translate3d(0, 100%, 0);
}

.reel-up-leave-active,
.reel-down-leave-active {
  position: absolute;
}

.reel-sheet-enter-active,
.reel-sheet-leave-active {
  transition: opacity 220ms ease;
}

.reel-sheet-enter-active section,
.reel-sheet-leave-active section {
  transition: transform 280ms ease;
}

.reel-sheet-enter-from,
.reel-sheet-leave-to {
  opacity: 0;
}

.reel-sheet-enter-from section,
.reel-sheet-leave-to section {
  transform: translateY(110%);
}
</style>

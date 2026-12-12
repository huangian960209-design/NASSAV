<script setup>
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import { RouterLink, useRouter } from 'vue-router'
import { actorApi, downloadApi, genreApi, publisherApi, resourceApi, seriesApi } from '../api/index.js'
import PlaybackWallCover from '../components/PlaybackWallCover.vue'
import PlaybackWallFilterWheel from '../components/PlaybackWallFilterWheel.vue'
import { usePlaybackProgress } from '../composables/usePlaybackProgress.js'
import { useRegionOptions } from '../composables/useRegionOptions.js'
import {
  clampWallCamera,
  expandedWallRect,
  visibleWallTiles,
  wallBlockHeight,
  wallShape,
  wallTileAtIndex,
} from '../lib/playback-wall-layout.js'
import { shouldOfferResume } from '../lib/playback-progress.js'
import { loadGroupListPins } from '../lib/group-list-pins.js'
import { isPhoneLayout } from '../lib/tablet-layout.js'
import { orderWheelOptions } from '../lib/wheel-options.js'

const PAGE_SIZE = 49
const router = useRouter()
const viewportRef = ref(null)
const videoRef = ref(null)
const resources = ref([])
const page = ref(0)
const pages = ref(1)
const total = ref(0)
const loading = ref(false)
const error = ref('')
const searchDraft = ref('')
const searchApplied = ref('')
const viewport = ref({ width: 0, height: 0 })
const camera = ref({ x: 16, y: 16, scale: 1 })
const settling = ref(false)
const selectedKey = ref('')
const paused = ref(true)
const currentTime = ref(0)
const mediaDuration = ref(0)
const playError = ref('')
const layoutSeed = ref(0)
const downloadFilter = ref('downloaded')
const regionFilter = ref('')
const actorFilter = ref('')
const genreFilter = ref('')
const publisherFilter = ref('')
const seriesFilter = ref('')
const genreMatch = ref('any')
const actorOptions = ref([])
const genreOptions = ref([])
const publisherOptions = ref([])
const seriesOptions = ref([])
const filtersOpen = ref(false)
const wheelVisible = ref(false)
const { regions: availableRegions, loadRegions } = useRegionOptions()
let requestId = 0

const visible = computed(() =>
  visibleWallTiles(resources.value.length, camera.value, viewport.value, layoutSeed.value)
)
const selectedTile = computed(() => {
  if (!selectedKey.value) return null
  return (
    visible.value.find((tile) => tile.key === selectedKey.value) ||
    wallTileAtIndex(
      resources.value.length,
      resources.value.findIndex(
        (_, index) =>
          wallTileAtIndex(resources.value.length, index, layoutSeed.value)?.key ===
          selectedKey.value
      ),
      layoutSeed.value
    )
  )
})
const selectedItem = computed(() => {
  const index = selectedTile.value?.index
  if (index == null || index < 0) return null
  return resources.value[index] || null
})
const selectedIndex = computed(() => selectedTile.value?.index ?? -1)
const streamUrl = computed(() =>
  selectedItem.value?.has_video ? downloadApi.getStreamUrl(selectedItem.value.avid) : ''
)
const playingAvid = computed(() => selectedItem.value?.avid || '')
usePlaybackProgress(playingAvid, videoRef)

const hasMore = computed(() => page.value > 0 && page.value < pages.value)
const contentLabel = computed(() => (downloadFilter.value === 'downloaded' ? '已下載' : '未下載'))
const summaryText = computed(() => {
  const count = total.value || resources.value.length
  const bits = [contentLabel.value]
  if (regionFilter.value) bits.push(regionFilter.value)
  const picked = [
    [actorFilter.value, actorOptions.value],
    [genreFilter.value, genreOptions.value],
    [publisherFilter.value, publisherOptions.value],
    [seriesFilter.value, seriesOptions.value],
  ]
  for (const [value, options] of picked) {
    if (!value) continue
    bits.push(options.find((item) => item.value === value)?.label || value)
  }
  return `${bits.join(' · ')} ${count} 部`
})

const pinnedPreviewKeys = ref(new Set())

function onPreviewActive(key, active) {
  const next = new Set(pinnedPreviewKeys.value)
  if (active) next.add(key)
  else next.delete(key)
  pinnedPreviewKeys.value = next
}

const tiles = computed(() => {
  const list = visible.value.slice()
  const count = resources.value.length
  for (const key of pinnedPreviewKeys.value) {
    if (list.some((tile) => tile.key === key)) continue
    const tile = wallTileAtIndex(count, Number(key), layoutSeed.value)
    if (tile) list.push(tile)
  }
  if (selectedTile.value && !list.some((tile) => tile.key === selectedTile.value.key)) {
    list.push(selectedTile.value)
  }
  return list
})

const worldStyle = computed(() => ({
  transform: `translate3d(${camera.value.x}px, ${camera.value.y}px, 0) scale(${camera.value.scale})`,
  transition: settling.value ? 'transform 420ms cubic-bezier(0.22, 1, 0.36, 1)' : 'none',
}))

let resizeObserver = null
let searchTimer = 0
let coastFrame = 0
let settleTimer = 0
let pointer = null
let dragged = false
let pendingCameraReset = true

function itemTitle(item) {
  return (
    item?.translated_title || item?.original_title || item?.source_title || item?.avid || '未命名'
  )
}

function coverSrc(item) {
  return item?.thumbnail_url || resourceApi.getCoverUrl(item.avid, 'medium')
}

function fmtDur(seconds) {
  const totalSeconds = Math.max(0, Math.floor(Number(seconds) || 0))
  const hours = Math.floor(totalSeconds / 3600)
  const minutes = Math.floor((totalSeconds % 3600) / 60)
  const remain = totalSeconds % 60
  const mm = String(minutes).padStart(2, '0')
  const ss = String(remain).padStart(2, '0')
  return hours ? `${hours}:${mm}:${ss}` : `${mm}:${ss}`
}

function tileStyle(tile) {
  const rect =
    selectedKey.value === tile.key
      ? expandedWallRect(tile)
      : { x: tile.x, y: tile.y, width: tile.width, height: tile.height }
  return {
    left: `${rect.x}px`,
    top: `${rect.y}px`,
    width: `${rect.width}px`,
    height: `${rect.height}px`,
    zIndex: selectedKey.value === tile.key ? 5 : 1,
  }
}

function applyCamera(next, animate = false) {
  const clamped = clampWallCamera(
    next,
    viewport.value,
    wallShape(resources.value.length, layoutSeed.value)
  )
  settling.value = animate
  camera.value = clamped
  if (settleTimer) window.clearTimeout(settleTimer)
  if (animate)
    settleTimer = window.setTimeout(() => {
      settling.value = false
    }, 440)
}

function stopCoast() {
  if (coastFrame) cancelAnimationFrame(coastFrame)
  coastFrame = 0
}

function revealTile(tile) {
  stopCoast()
  const rect = expandedWallRect(tile)
  const scale = Math.min(
    camera.value.scale,
    (viewport.value.width - 48) / rect.width,
    (viewport.value.height - 64) / rect.height
  )
  applyCamera(
    {
      scale,
      x: viewport.value.width / 2 - (rect.x + rect.width / 2) * scale,
      y: viewport.value.height / 2 - (rect.y + rect.height / 2) * scale,
    },
    true
  )
}

function selectIndex(index, animate = true) {
  const tile = wallTileAtIndex(resources.value.length, index, layoutSeed.value)
  if (!tile) return
  playError.value = ''
  paused.value = true
  currentTime.value = 0
  mediaDuration.value = 0
  selectedKey.value = tile.key
  if (animate) revealTile(tile)
}

function closeSelection() {
  selectedKey.value = ''
  playError.value = ''
  paused.value = true
}

function zoom(factor) {
  stopCoast()
  const old = camera.value
  const scale = Math.min(1.6, Math.max(0.35, old.scale * factor))
  applyCamera({
    scale,
    x: viewport.value.width / 2 - ((viewport.value.width / 2 - old.x) * scale) / old.scale,
    y: viewport.value.height / 2 - ((viewport.value.height / 2 - old.y) * scale) / old.scale,
  })
}

function resetCamera(animate = false) {
  stopCoast()
  if (!viewport.value.width || !viewport.value.height || !resources.value.length) return
  pendingCameraReset = false
  const scale = isPhoneLayout() ? 0.78 : 1
  applyCamera({ x: -8, y: 0, scale }, animate)
}

function toggleWheel() {
  wheelVisible.value = !wheelVisible.value
  if (!wheelVisible.value) filtersOpen.value = false
}

function reshuffleWall() {
  layoutSeed.value = Math.floor(Math.random() * 0x7fffffff) + 1
  applyCamera(camera.value)
}

function listParams(pageNumber) {
  const params = {
    page: pageNumber,
    page_size: PAGE_SIZE,
    file_exists: downloadFilter.value === 'downloaded',
  }
  if (searchApplied.value) params.search = searchApplied.value
  if (regionFilter.value) params.region = regionFilter.value
  if (actorFilter.value) params.actor = actorFilter.value
  if (genreFilter.value) params.genre = genreFilter.value
  if (genreFilter.value && genreMatch.value === 'all') params.genre_match = 'all'
  if (publisherFilter.value) params.publisher = publisherFilter.value
  if (seriesFilter.value) params.series = seriesFilter.value
  return params
}

async function loadWheelCatalog(api, scope, target) {
  try {
    const rows = []
    let page = 1
    let pages = 1
    do {
      const response = await api.getList({
        page,
        page_size: 200,
        order_by: 'count',
        order: 'desc',
      })
      const batch = Array.isArray(response?.data) ? response.data : []
      rows.push(...batch)
      pages = Number(response?.pagination?.pages || 1)
      page += 1
    } while (page <= pages && page <= 20)
    target.value = orderWheelOptions(rows, loadGroupListPins(scope))
  } catch {
    target.value = orderWheelOptions([], [])
  }
}

async function refreshCatalogs() {
  await Promise.all([
    loadWheelCatalog(actorApi, 'actors', actorOptions),
    loadWheelCatalog(genreApi, 'genres', genreOptions),
    loadWheelCatalog(publisherApi, 'publishers', publisherOptions),
    loadWheelCatalog(seriesApi, 'series', seriesOptions),
  ])
}

async function refreshRegions() {
  const params = { file_exists: downloadFilter.value === 'downloaded' }
  if (searchApplied.value) params.search = searchApplied.value
  await loadRegions(params)
}

async function loadNext() {
  if (loading.value) return
  if (page.value > 0 && page.value >= pages.value) return
  const id = requestId
  loading.value = true
  error.value = ''
  const nextPage = page.value + 1
  try {
    const response = await resourceApi.getList(listParams(nextPage))
    if (id !== requestId) return
    const batch = Array.isArray(response?.data) ? response.data : []
    const pagination = response?.pagination || {}
    const seen = new Set(resources.value.map((item) => item.avid))
    resources.value = resources.value.concat(
      batch.filter((item) => item?.avid && !seen.has(item.avid))
    )
    page.value = Number(pagination.page || nextPage)
    pages.value = batch.length ? Number(pagination.pages || page.value) : page.value
    total.value = Number(pagination.total ?? resources.value.length)
  } catch {
    if (id === requestId) error.value = '讀取館藏失敗'
  } finally {
    if (id !== requestId) return
    loading.value = false
    if (pendingCameraReset) resetCamera()
    else applyCamera(camera.value)
  }
}

async function reload() {
  requestId += 1
  const id = requestId
  loading.value = false
  pendingCameraReset = true
  layoutSeed.value = 0
  pinnedPreviewKeys.value = new Set()
  resources.value = []
  page.value = 0
  pages.value = 1
  total.value = 0
  closeSelection()
  await refreshRegions()
  if (id !== requestId) return
  await loadNext()
}

function onSearchInput() {
  if (searchTimer) window.clearTimeout(searchTimer)
  searchTimer = window.setTimeout(() => {
    searchApplied.value = searchDraft.value.trim()
    void reload()
  }, 300)
}

function maybeLoadMore() {
  if (!hasMore.value || loading.value || error.value || !viewport.value.height) return
  const extent = wallShape(resources.value.length, layoutSeed.value)
  if (!extent.width || !extent.height || camera.value.scale <= 0) return
  const scale = camera.value.scale
  const viewRight = (-camera.value.x + viewport.value.width) / scale
  const viewBottom = (-camera.value.y + viewport.value.height) / scale
  const margin = wallBlockHeight()
  if (viewRight > extent.width - margin || viewBottom > extent.height - margin) void loadNext()
}

function onPointerDown(event) {
  if (event.button !== 0 || pointer) return
  if (event.target instanceof Element && event.target.closest('button, input, a, video')) return
  stopCoast()
  settling.value = false
  dragged = false
  pointer = {
    id: event.pointerId,
    x: event.clientX,
    y: event.clientY,
    cameraX: camera.value.x,
    cameraY: camera.value.y,
    lastX: event.clientX,
    lastY: event.clientY,
    time: event.timeStamp,
    vx: 0,
    vy: 0,
  }
}

function onPointerMove(event) {
  if (!pointer || pointer.id !== event.pointerId) return
  const dx = event.clientX - pointer.x
  const dy = event.clientY - pointer.y
  if (!dragged && Math.hypot(dx, dy) > 7) {
    dragged = true
    event.currentTarget.setPointerCapture(event.pointerId)
  }
  const elapsed = event.timeStamp - pointer.time
  if (elapsed > 0) {
    pointer.vx = (event.clientX - pointer.lastX) / elapsed
    pointer.vy = (event.clientY - pointer.lastY) / elapsed
  }
  pointer.lastX = event.clientX
  pointer.lastY = event.clientY
  pointer.time = event.timeStamp
  if (dragged) applyCamera({ ...camera.value, x: pointer.cameraX + dx, y: pointer.cameraY + dy })
}

function cancelPointer() {
  pointer = null
  stopCoast()
}

function bindVideo(el) {
  videoRef.value = el instanceof HTMLVideoElement ? el : null
}

function onPointerUp(event) {
  if (!pointer || pointer.id !== event.pointerId) return
  const from = pointer
  pointer = null
  if (event.currentTarget.hasPointerCapture?.(event.pointerId)) {
    event.currentTarget.releasePointerCapture(event.pointerId)
  }
  if (!dragged || event.timeStamp - from.time > 80) return
  let previous = performance.now()
  let vx = Math.max(-4, Math.min(4, from.vx))
  let vy = Math.max(-4, Math.min(4, from.vy))
  const coast = (now) => {
    const dt = Math.min(50, now - previous)
    previous = now
    const old = camera.value
    applyCamera({ ...old, x: old.x + vx * dt, y: old.y + vy * dt })
    vx = camera.value.x === old.x ? 0 : vx * Math.exp(-dt / 280)
    vy = camera.value.y === old.y ? 0 : vy * Math.exp(-dt / 280)
    if (Math.hypot(vx, vy) < 0.04) {
      coastFrame = 0
      return
    }
    coastFrame = requestAnimationFrame(coast)
  }
  coastFrame = requestAnimationFrame(coast)
}

function onTileClick(tile) {
  if (dragged) {
    dragged = false
    return
  }
  if (selectedKey.value === tile.key) return
  selectIndex(tile.index)
}

function onWheel(event) {
  if (event.target instanceof Element && event.target.closest('video')) return
  if (event.ctrlKey || event.metaKey) {
    zoom(event.deltaY > 0 ? 1 / 1.08 : 1.08)
    return
  }
  const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? viewport.value.height : 1
  const dx = (event.shiftKey && !event.deltaX ? event.deltaY : event.deltaX) * unit
  const dy = (event.shiftKey && !event.deltaX ? 0 : event.deltaY) * unit
  stopCoast()
  applyCamera({ ...camera.value, x: camera.value.x - dx, y: camera.value.y - dy })
}

function onKeydown(event) {
  if (event.target instanceof Element && event.target.closest('input')) return
  if (event.key === 'Escape') {
    if (selectedKey.value) closeSelection()
    else router.push('/resources')
    return
  }
  const step = {
    ArrowLeft: [180, 0],
    ArrowRight: [-180, 0],
    ArrowUp: [0, 180],
    ArrowDown: [0, -180],
  }[event.key]
  if (!step) return
  event.preventDefault()
  stopCoast()
  applyCamera({ ...camera.value, x: camera.value.x + step[0], y: camera.value.y + step[1] })
}

function syncPlayback() {
  const video = videoRef.value
  if (!video) return
  paused.value = video.paused
  currentTime.value = video.currentTime || 0
  mediaDuration.value = Number.isFinite(video.duration) ? video.duration : 0
}

function onLoadedMetadata() {
  const video = videoRef.value
  const item = selectedItem.value
  if (!video || !item) return
  syncPlayback()
  const resumeAt = Number(item.playback_position_seconds) || 0
  if (shouldOfferResume(resumeAt, video.duration || item.duration || 0)) {
    video.currentTime = resumeAt
  }
  video.play().catch(() => {
    paused.value = true
  })
}

async function togglePlay() {
  const video = videoRef.value
  if (!video) return
  playError.value = ''
  try {
    if (video.paused) await video.play()
    else video.pause()
  } catch {
    playError.value = '無法開始播放'
  }
}

function seek(event) {
  const video = videoRef.value
  if (!video) return
  video.currentTime = Number(event.target.value)
  syncPlayback()
}

function onEnded() {
  if (selectedIndex.value >= 0 && selectedIndex.value < resources.value.length - 1) {
    selectIndex(selectedIndex.value + 1)
  }
}

watch([camera, () => resources.value.length, viewport], maybeLoadMore)
watch(searchDraft, onSearchInput)
watch([downloadFilter, regionFilter, actorFilter, genreFilter, genreMatch, publisherFilter, seriesFilter], () => {
  void reload()
})

onMounted(() => {
  window.addEventListener('keydown', onKeydown)
  if (viewportRef.value) {
    resizeObserver = new ResizeObserver(([entry]) => {
      if (!entry) return
      viewport.value = { width: entry.contentRect.width, height: entry.contentRect.height }
      if (pendingCameraReset) resetCamera()
      else applyCamera(camera.value)
    })
    resizeObserver.observe(viewportRef.value)
  }
  pendingCameraReset = true
  void refreshRegions()
  void refreshCatalogs()
  void loadNext()
})

onUnmounted(() => {
  window.removeEventListener('keydown', onKeydown)
  resizeObserver?.disconnect()
  stopCoast()
  if (searchTimer) window.clearTimeout(searchTimer)
  if (settleTimer) window.clearTimeout(settleTimer)
})
</script>

<template>
  <div class="wall-stage">
    <div class="wall-toolbar">
      <div class="flex items-center gap-2">
        <button
          type="button"
          class="flex h-10 items-center gap-2 rounded-lg border border-white/10 bg-secondary px-3 text-sm text-primary shadow-md transition-colors duration-200 hover:bg-opacity-80"
          @click="router.push('/resources')"
        >
          <svg
            class="h-4 w-4"
            viewBox="0 0 20 20"
            fill="none"
            stroke="currentColor"
            stroke-width="1.8"
          >
            <path stroke-linecap="round" stroke-linejoin="round" d="M12 4 6 10l6 6" />
          </svg>
          返回
        </button>
        <p class="hidden text-sm text-secondary sm:block">播放牆 · {{ summaryText }}</p>
      </div>
      <div class="flex items-center gap-2">
        <label class="sr-only" for="wall-search">搜尋番號或標題</label>
        <input
          id="wall-search"
          v-model="searchDraft"
          type="search"
          placeholder="搜尋"
          class="h-10 w-36 rounded-lg border border-white/10 bg-secondary px-3 text-sm text-primary shadow-md outline-none placeholder:text-muted sm:w-52"
        />
        <button
          type="button"
          class="wall-wheel-toggle flex h-10 shrink-0 items-center gap-2 whitespace-nowrap rounded-lg border border-white/10 bg-secondary px-3 text-sm text-primary shadow-md transition-colors duration-200 hover:bg-opacity-80"
          :aria-pressed="wheelVisible"
          :aria-label="wheelVisible ? '隱藏輪盤' : '顯示輪盤'"
          @click="toggleWheel"
        >
          <svg
            class="h-4 w-4"
            viewBox="0 0 20 20"
            fill="none"
            stroke="currentColor"
            stroke-width="1.8"
            aria-hidden="true"
          >
            <circle cx="10" cy="10" r="6.2" />
            <path stroke-linecap="round" d="M10 3.8v1.6M10 14.6v1.6M3.8 10h1.6M14.6 10h1.6" />
          </svg>
          輪盤
        </button>
        <button
          type="button"
          class="flex h-10 items-center gap-2 rounded-lg border border-white/10 bg-secondary px-3 text-sm text-primary shadow-md transition-colors duration-200 hover:bg-opacity-80"
          aria-label="重新排列影片大小與位置"
          @click="reshuffleWall"
        >
          <svg
            class="h-4 w-4"
            viewBox="0 0 20 20"
            fill="none"
            stroke="currentColor"
            stroke-width="1.8"
          >
            <path stroke-linecap="round" stroke-linejoin="round" d="M16.5 10a6.5 6.5 0 1 1-1.6-4.2" />
            <path stroke-linecap="round" stroke-linejoin="round" d="M16.5 3.5V6.7H13.3" />
          </svg>
          重排
        </button>
        <button
          type="button"
          class="flex h-10 w-10 items-center justify-center rounded-lg border border-white/10 bg-secondary text-primary shadow-md transition-colors duration-200 hover:bg-opacity-80"
          aria-label="縮小"
          @click="zoom(1 / 1.2)"
        >
          <svg
            class="h-4 w-4"
            viewBox="0 0 20 20"
            fill="none"
            stroke="currentColor"
            stroke-width="1.8"
          >
            <path stroke-linecap="round" d="M5 10h10" />
          </svg>
        </button>
        <button
          type="button"
          class="flex h-10 w-10 items-center justify-center rounded-lg border border-white/10 bg-secondary text-primary shadow-md transition-colors duration-200 hover:bg-opacity-80"
          aria-label="放大"
          @click="zoom(1.2)"
        >
          <svg
            class="h-4 w-4"
            viewBox="0 0 20 20"
            fill="none"
            stroke="currentColor"
            stroke-width="1.8"
          >
            <path stroke-linecap="round" d="M10 5v10M5 10h10" />
          </svg>
        </button>
      </div>
    </div>

    <div
      ref="viewportRef"
      class="wall-viewport"
      @pointerdown="onPointerDown"
      @pointermove="onPointerMove"
      @pointerup="onPointerUp"
      @pointercancel="cancelPointer"
      @wheel.prevent="onWheel"
    >
    <PlaybackWallFilterWheel
      v-show="wheelVisible"
      v-model:open="filtersOpen"
      v-model:download-filter="downloadFilter"
      v-model:region-filter="regionFilter"
      v-model:actor-filter="actorFilter"
      v-model:genre-filter="genreFilter"
      v-model:publisher-filter="publisherFilter"
      v-model:series-filter="seriesFilter"
      v-model:genre-match="genreMatch"
      :regions="availableRegions"
      :actor-options="actorOptions"
      :genre-options="genreOptions"
      :publisher-options="publisherOptions"
      :series-options="seriesOptions"
    />
    <div class="absolute top-0 left-0 origin-top-left will-change-transform" :style="worldStyle">
      <article
        v-for="tile in tiles"
        :key="tile.key"
        class="wall-tile absolute overflow-hidden bg-secondary"
        :class="
          selectedKey === tile.key
            ? 'z-10'
            : selectedKey
              ? 'opacity-50'
              : 'wall-tile-resting hover:shadow-lg'
        "
        :style="tileStyle(tile)"
        :role="selectedKey === tile.key ? 'group' : 'button'"
        :tabindex="selectedKey === tile.key ? -1 : 0"
        :aria-label="
          selectedKey === tile.key
            ? itemTitle(resources[tile.index])
            : `展開 ${resources[tile.index]?.avid || ''}`
        "
        @click="onTileClick(tile)"
        @keydown.enter.prevent="selectIndex(tile.index)"
      >
        <PlaybackWallCover
          :avid="resources[tile.index]?.avid || ''"
          :src="coverSrc(resources[tile.index])"
          :alt="itemTitle(resources[tile.index])"
          :enabled="selectedKey !== tile.key && resources[tile.index]?.has_video !== false"
          :dimmed="selectedKey === tile.key && Boolean(streamUrl)"
          @active-change="onPreviewActive(tile.key, $event)"
        />
        <div
          v-if="selectedKey !== tile.key"
          class="pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/70 to-transparent p-3"
        >
          <p class="truncate text-sm font-medium text-white">{{ resources[tile.index]?.avid }}</p>
          <p class="truncate text-xs text-white/80">{{ itemTitle(resources[tile.index]) }}</p>
        </div>
        <div v-else class="absolute inset-0 flex flex-col" @click.stop @pointerdown.stop>
          <video
            v-if="streamUrl"
            :ref="bindVideo"
            class="min-h-0 flex-1 bg-black object-contain"
            :src="streamUrl"
            playsinline
            @loadedmetadata="onLoadedMetadata"
            @play="syncPlayback"
            @pause="syncPlayback"
            @timeupdate="syncPlayback"
            @ended="onEnded"
            @error="playError = '這部影片無法播放'"
          />
          <div
            v-else
            class="flex flex-1 items-center justify-center px-6 text-center text-sm text-secondary"
          >
            這部還沒有可播放的影片
          </div>
          <div class="absolute left-3 top-3 right-3 flex items-start justify-between gap-3">
            <div class="min-w-0 rounded-lg bg-black/55 px-3 py-2 text-white">
              <p class="truncate text-sm font-medium">{{ selectedItem?.avid }}</p>
              <p class="truncate text-xs text-white/80">{{ itemTitle(selectedItem) }}</p>
            </div>
            <button
              type="button"
              class="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-black/55 text-white transition-colors duration-200 hover:bg-black/70"
              aria-label="收合"
              @click="closeSelection"
            >
              <svg
                class="h-4 w-4"
                viewBox="0 0 20 20"
                fill="none"
                stroke="currentColor"
                stroke-width="1.8"
              >
                <path stroke-linecap="round" d="M5 5l10 10M15 5L5 15" />
              </svg>
            </button>
          </div>
          <div
            class="absolute inset-x-3 bottom-3 rounded-lg border border-white/10 bg-secondary/95 p-3 shadow-lg"
          >
            <p v-if="playError" class="mb-2 text-xs text-accent-danger">{{ playError }}</p>
            <div class="flex items-center gap-2">
              <button
                type="button"
                class="flex h-9 w-9 items-center justify-center rounded-lg bg-accent-primary text-white transition-colors duration-200 hover:bg-opacity-80 disabled:opacity-40"
                :disabled="selectedIndex <= 0"
                aria-label="上一部"
                @click="selectIndex(selectedIndex - 1)"
              >
                <svg class="h-4 w-4" viewBox="0 0 20 20" fill="currentColor">
                  <path d="M4 4h2v12H4zM16.5 4.8 8 10l8.5 5.2z" />
                </svg>
              </button>
              <button
                type="button"
                class="flex h-9 w-9 items-center justify-center rounded-lg bg-accent-primary text-white transition-colors duration-200 hover:bg-opacity-80"
                :aria-label="paused ? '播放' : '暫停'"
                @click="togglePlay"
              >
                <svg v-if="paused" class="h-4 w-4" viewBox="0 0 20 20" fill="currentColor">
                  <path d="M6 4.5v11l10-5.5z" />
                </svg>
                <svg v-else class="h-4 w-4" viewBox="0 0 20 20" fill="currentColor">
                  <path d="M5 4h3.5v12H5zM11.5 4H15v12h-3.5z" />
                </svg>
              </button>
              <button
                type="button"
                class="flex h-9 w-9 items-center justify-center rounded-lg bg-accent-primary text-white transition-colors duration-200 hover:bg-opacity-80 disabled:opacity-40"
                :disabled="selectedIndex < 0 || selectedIndex >= resources.length - 1"
                aria-label="下一部"
                @click="selectIndex(selectedIndex + 1)"
              >
                <svg class="h-4 w-4" viewBox="0 0 20 20" fill="currentColor">
                  <path d="M3.5 4.8 12 10 3.5 15.2zM14 4h2v12h-2z" />
                </svg>
              </button>
              <RouterLink
                v-if="selectedItem"
                class="ml-auto rounded-lg px-3 py-2 text-sm text-accent-primary transition-colors duration-200 hover:bg-white/5"
                :to="`/resource/${selectedItem.avid}`"
              >
                詳情
              </RouterLink>
            </div>
            <div class="mt-2 flex items-center gap-2 text-xs text-secondary">
              <span class="w-12 shrink-0 tabular-nums">{{ fmtDur(currentTime) }}</span>
              <input
                class="h-1 flex-1 accent-[var(--accent-primary)]"
                type="range"
                min="0"
                :max="mediaDuration || selectedItem?.duration || 0"
                step="0.1"
                :value="currentTime"
                aria-label="播放進度"
                @input="seek"
              />
              <span class="w-12 shrink-0 text-right tabular-nums">{{
                fmtDur(mediaDuration || selectedItem?.duration)
              }}</span>
            </div>
          </div>
        </div>
      </article>
    </div>

    <div
      class="pointer-events-none absolute bottom-4 left-4 right-4 flex items-end justify-between gap-3"
    >
      <p class="rounded-lg bg-secondary/90 px-3 py-2 text-xs text-muted shadow-md">
        拖動瀏覽 · Shift + 滾輪橫移 · Esc 返回
      </p>
      <button
        v-if="error"
        type="button"
        class="pointer-events-auto rounded-lg bg-accent-danger px-3 py-2 text-sm text-white transition-colors duration-200 hover:bg-opacity-80"
        @click="loadNext"
      >
        {{ error }}，重試
      </button>
      <p
        v-else-if="loading"
        class="rounded-lg bg-secondary/90 px-3 py-2 text-xs text-secondary shadow-md"
      >
        載入中
      </p>
      <p
        v-else-if="!resources.length"
        class="rounded-lg bg-secondary/90 px-3 py-2 text-xs text-secondary shadow-md"
      >
        沒有符合的影片
      </p>
    </div>
    </div>
  </div>
</template>

<style scoped>
.wall-tile {
  transform-origin: center center;
  transition:
    left var(--duration-normal) var(--ease-standard),
    top var(--duration-normal) var(--ease-standard),
    width var(--duration-normal) var(--ease-standard),
    height var(--duration-normal) var(--ease-standard),
    translate var(--spring-pane-ms) var(--spring-pane),
    scale var(--spring-pane-ms) var(--spring-pane),
    box-shadow var(--duration-normal) var(--ease-standard);
}

.wall-tile-resting:hover {
  z-index: 10;
  translate: 0 -0.3rem;
  scale: 1.02;
}

.wall-stage {
  position: fixed;
  top: 0;
  right: 0;
  bottom: 0;
  left: calc(var(--sidebar-width) + var(--sidebar-gap));
  z-index: 1;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  color: var(--text-primary);
}

.wall-toolbar {
  display: flex;
  flex: none;
  align-items: center;
  justify-content: space-between;
  gap: 0.75rem;
  padding: 1rem 1rem 0.75rem;
}

.wall-wheel-toggle[aria-pressed='true'] {
  border-color: color-mix(in srgb, var(--accent-primary) 55%, transparent);
  color: var(--accent-primary-text);
}

.wall-viewport {
  position: relative;
  flex: 1;
  min-height: 0;
  overflow: hidden;
}

@media (max-width: 767px) {
  .wall-stage {
    top: 3.5rem;
    left: 0;
  }
}
</style>

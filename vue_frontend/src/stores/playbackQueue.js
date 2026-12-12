import { defineStore } from 'pinia'
import { computed, ref, watch } from 'vue'
import { applyDesktopSavedQueueImport } from '../lib/desktop-saved-queue-import.js'
import {
  buildSavedPlaybackQueue,
  findSavedPlaybackQueue,
  liveQueueItemFromSavedPresetItem,
  loadSavedPlaybackQueues,
  normalizePresetSegment,
  normalizePresetSegments,
  persistSavedPlaybackQueues,
  removeSavedPlaybackQueue,
  snapshotLiveQueueItemForPreset,
  upsertSavedPlaybackQueue,
} from '../lib/saved-playback-queues.js'
import {
  buildInitialQuadSlotIndices,
  findNextPlayableIndex,
  listPlayableQueueIndices,
  normalizeQueueItem,
  PLAYBACK_QUEUE_STORAGE_KEY,
  QUAD_SLOT_COUNT,
  reconcileQuadSlotIndices,
  reorderQueueItems,
  resolveIndexAfterReorder,
  snapshotLiveQueueItemForPersistence,
  THEATER_LAYOUT_QUAD,
  THEATER_LAYOUT_SINGLE,
} from '../lib/theater-mode.js'

export const usePlaybackQueueStore = defineStore('playbackQueue', () => {
  const items = ref([])
  const currentIndex = ref(-1)
  const theaterOpen = ref(false)
  /** 手機劇院這次開啟改播目前佇列，而不是全部已下載精華。 */
  const orderedQueuePlayback = ref(false)
  /** 側欄「隨機播放」：全螢幕精華直向播放，不走播放佇列。不寫入本機。 */
  const randomPlayOpen = ref(false)
  const theaterLayout = ref(THEATER_LAYOUT_SINGLE)
  const quadSlotIndices = ref(Array.from({ length: QUAD_SLOT_COUNT }, () => -1))
  const autoPlayNext = ref(true)
  const skipOnFailure = ref(true)
  /** 劇院模式：有備註區段時只播區段；無區段則播整部 */
  const playSegmentsOnly = ref(false)
  /** 單格劇院：佇列內多個區段時隨機跳轉（非依序） */
  const randomSegmentPlayback = ref(false)
  const savedQueuePresets = ref(loadSavedPlaybackQueues())
  /** 邊看邊編輯收藏佇列自訂區段 */
  const editingSavedPresetId = ref(null)
  const presetEditDraft = ref(null)
  const presetEditPendingRangeStart = ref(null)

  const count = computed(() => items.value.length)
  const isEditingSavedPreset = computed(() => Boolean(editingSavedPresetId.value))
  const savedPresetCount = computed(() => savedQueuePresets.value.length)
  const currentItem = computed(() =>
    currentIndex.value >= 0 && currentIndex.value < items.value.length
      ? items.value[currentIndex.value]
      : null
  )
  const hasItems = computed(() => items.value.length > 0)
  const isQuadTheater = computed(() => theaterLayout.value === THEATER_LAYOUT_QUAD)
  const playableQueueCount = computed(() => listPlayableQueueIndices(items.value).length)
  const canUseQuadTheater = computed(
    () => playableQueueCount.value > 0 && !editingSavedPresetId.value
  )

  function syncQuadSlotsToQueue() {
    quadSlotIndices.value = reconcileQuadSlotIndices(quadSlotIndices.value, items.value.length)
  }

  function persist() {
    if (typeof localStorage === 'undefined') return
    localStorage.setItem(
      PLAYBACK_QUEUE_STORAGE_KEY,
      JSON.stringify({
        items: items.value
          .map((entry) => snapshotLiveQueueItemForPersistence(entry))
          .filter(Boolean),
        currentIndex: currentIndex.value,
        autoPlayNext: autoPlayNext.value,
        skipOnFailure: skipOnFailure.value,
        playSegmentsOnly: playSegmentsOnly.value,
        randomSegmentPlayback: randomSegmentPlayback.value,
      })
    )
  }

  function restore() {
    if (typeof localStorage === 'undefined') return
    try {
      const raw = localStorage.getItem(PLAYBACK_QUEUE_STORAGE_KEY)
      if (!raw) return
      const saved = JSON.parse(raw)
      if (!saved || typeof saved !== 'object') throw new Error('invalid')
      if (Array.isArray(saved.items)) {
        items.value = saved.items
          .map((entry) => snapshotLiveQueueItemForPersistence(entry))
          .filter(Boolean)
      }
      if (Number.isInteger(saved.currentIndex)) {
        currentIndex.value = Math.min(
          Math.max(saved.currentIndex, -1),
          items.value.length - 1
        )
      }
      if (typeof saved.autoPlayNext === 'boolean') autoPlayNext.value = saved.autoPlayNext
      if (typeof saved.skipOnFailure === 'boolean') {
        skipOnFailure.value = saved.skipOnFailure
      }
      if (typeof saved.playSegmentsOnly === 'boolean') {
        playSegmentsOnly.value = saved.playSegmentsOnly
      }
      if (typeof saved.randomSegmentPlayback === 'boolean') {
        randomSegmentPlayback.value = saved.randomSegmentPlayback
      }
    } catch {
      localStorage.removeItem(PLAYBACK_QUEUE_STORAGE_KEY)
    }
  }

  restore()

  void applyDesktopSavedQueueImport(savedQueuePresets.value).then((merged) => {
    if (merged) {
      savedQueuePresets.value = merged
    }
  })

  watch(
    [items, currentIndex, autoPlayNext, skipOnFailure, playSegmentsOnly, randomSegmentPlayback],
    persist,
    { deep: true }
  )

  watch(currentIndex, () => {
    if (!editingSavedPresetId.value) return
    presetEditPendingRangeStart.value = null
    applyDraftSegmentsToLiveItem(currentIndex.value)
  })

  /**
   * @param {Record<string, unknown> | Record<string, unknown>[]} payload
   * @returns {number} newly added count
   */
  function enqueue(payload) {
    const list = Array.isArray(payload) ? payload : [payload]
    let added = 0
    for (const entry of list) {
      const normalized = liveQueueItemFromSavedPresetItem(entry)
      if (!normalized) continue
      items.value.push(normalized)
      added += 1
    }
    if (added > 0 && currentIndex.value < 0) {
      currentIndex.value = findNextPlayableIndex(items.value, 0)
      if (currentIndex.value < 0) currentIndex.value = 0
    }
    return added
  }

  function removeAt(index) {
    const idx = Number(index)
    if (idx < 0 || idx >= items.value.length) return
    items.value.splice(idx, 1)
    if (items.value.length === 0) {
      currentIndex.value = -1
      syncQuadSlotsToQueue()
      return
    }
    if (currentIndex.value === idx) {
      currentIndex.value = findNextPlayableIndex(items.value, idx)
      if (currentIndex.value < 0) currentIndex.value = Math.min(idx, items.value.length - 1)
    } else if (currentIndex.value > idx) {
      currentIndex.value -= 1
    }
    quadSlotIndices.value = reconcileQuadSlotIndices(
      quadSlotIndices.value.map((slotIndex) => {
        if (slotIndex < 0) return -1
        if (slotIndex === idx) return -1
        if (slotIndex > idx) return slotIndex - 1
        return slotIndex
      }),
      items.value.length
    )
  }

  function moveItem(fromIndex, toIndex) {
    const from = Number(fromIndex)
    const to = Number(toIndex)
    const next = reorderQueueItems(items.value, from, to)
    if (next === items.value) return
    currentIndex.value = resolveIndexAfterReorder(
      currentIndex.value,
      from,
      to,
      items.value.length
    )
    items.value = next
  }

  function moveUp(index) {
    const idx = Number(index)
    if (idx <= 0) return
    moveItem(idx, idx - 1)
  }

  function moveDown(index) {
    const idx = Number(index)
    if (idx < 0 || idx >= items.value.length - 1) return
    moveItem(idx, idx + 1)
  }

  function clearQueue() {
    items.value = []
    currentIndex.value = -1
    syncQuadSlotsToQueue()
  }

  function applyQueueSettings(settings) {
    if (!settings || typeof settings !== 'object') return
    if (typeof settings.autoPlayNext === 'boolean') autoPlayNext.value = settings.autoPlayNext
    if (typeof settings.skipOnFailure === 'boolean') skipOnFailure.value = settings.skipOnFailure
    if (typeof settings.playSegmentsOnly === 'boolean') {
      playSegmentsOnly.value = settings.playSegmentsOnly
    }
    if (typeof settings.randomSegmentPlayback === 'boolean') {
      randomSegmentPlayback.value = settings.randomSegmentPlayback
    }
  }

  /**
   * 以指定順序取代目前佇列（非追加）。
   * @param {Record<string, unknown> | Record<string, unknown>[]} payload
   * @param {{ settings?: object, startIndex?: number }} [options]
   * @returns {number} loaded count
   */
  function replaceQueue(payload, options = {}) {
    const list = Array.isArray(payload) ? payload : [payload]
    const normalized = list
      .map((entry) => liveQueueItemFromSavedPresetItem(entry) || normalizeQueueItem(entry))
      .filter(Boolean)
    items.value = normalized
    if (options.settings) applyQueueSettings(options.settings)
    if (!normalized.length) {
      currentIndex.value = -1
      return 0
    }
    const preferred = Number(options.startIndex)
    if (Number.isInteger(preferred) && preferred >= 0 && preferred < normalized.length) {
      currentIndex.value = preferred
    } else {
      const playable = findNextPlayableIndex(normalized, 0)
      currentIndex.value = playable >= 0 ? playable : 0
    }
    return normalized.length
  }

  function refreshSavedQueuePresets() {
    savedQueuePresets.value = loadSavedPlaybackQueues()
  }

  /**
   * @param {string} name
   * @returns {import('../lib/saved-playback-queues.js').SavedPlaybackQueue | null}
   */
  function currentQueueSettingsSnapshot() {
    return {
      autoPlayNext: autoPlayNext.value,
      skipOnFailure: skipOnFailure.value,
      playSegmentsOnly: playSegmentsOnly.value,
      randomSegmentPlayback: randomSegmentPlayback.value,
    }
  }

  function saveCurrentQueueAsPreset(name) {
    return saveItemsAsPreset(name, items.value, currentQueueSettingsSnapshot())
  }

  /**
   * @param {string} name
   * @param {Record<string, unknown> | Record<string, unknown>[]} payload
   * @param {object} [settings]
   */
  function saveItemsAsPreset(name, payload, settings) {
    const list = Array.isArray(payload) ? payload : [payload]
    const preset = buildSavedPlaybackQueue({
      name,
      items: list.map((entry) => snapshotLiveQueueItemForPreset(entry)).filter(Boolean),
      settings: settings || currentQueueSettingsSnapshot(),
    })
    if (!preset) return null
    savedQueuePresets.value = upsertSavedPlaybackQueue(savedQueuePresets.value, preset)
    persistSavedPlaybackQueues(savedQueuePresets.value)
    return preset
  }

  /**
   * @param {string} presetId
   * @returns {boolean}
   */
  function loadSavedQueuePreset(presetId) {
    const preset = findSavedPlaybackQueue(savedQueuePresets.value, presetId)
    if (!preset) return false
    cancelPresetEditDraft()
    replaceQueue(preset.items, { settings: preset.settings })
    return true
  }

  /**
   * @param {import('../lib/saved-playback-queues.js').SavedPlaybackQueue} presetDraft
   * @returns {import('../lib/saved-playback-queues.js').SavedPlaybackQueue | null}
   */
  function updateSavedQueuePreset(presetDraft) {
    const built = buildSavedPlaybackQueue({
      id: presetDraft.id,
      name: presetDraft.name,
      createdAt: presetDraft.createdAt,
      items: presetDraft.items,
      settings: presetDraft.settings,
    })
    if (!built) return null
    savedQueuePresets.value = upsertSavedPlaybackQueue(savedQueuePresets.value, built)
    persistSavedPlaybackQueues(savedQueuePresets.value)
    return built
  }

  /**
   * @param {string} presetId
   * @returns {boolean}
   */
  function deleteSavedQueuePreset(presetId) {
    const before = savedQueuePresets.value.length
    savedQueuePresets.value = removeSavedPlaybackQueue(savedQueuePresets.value, presetId)
    if (savedQueuePresets.value.length === before) return false
    persistSavedPlaybackQueues(savedQueuePresets.value)
    if (editingSavedPresetId.value === presetId) {
      cancelPresetEditDraft()
    }
    return true
  }

  function clonePresetForEdit(preset) {
    return JSON.parse(JSON.stringify(preset))
  }

  function applyDraftSegmentsToLiveItem(itemIndex) {
    const draftItem = presetEditDraft.value?.items?.[itemIndex]
    if (!draftItem || itemIndex < 0 || itemIndex >= items.value.length) return
    const segments = normalizePresetSegments(draftItem.segments)
    draftItem.segments = segments
    const live = items.value[itemIndex]
    items.value[itemIndex] = {
      ...live,
      presetSegments: segments.map((seg) => ({ ...seg })),
    }
  }

  function syncAllDraftSegmentsToLiveQueue() {
    if (!presetEditDraft.value) return
    for (let i = 0; i < items.value.length; i += 1) {
      applyDraftSegmentsToLiveItem(i)
    }
  }

  /**
   * @param {string} presetId
   * @returns {boolean}
   */
  function startEditingSavedPreset(presetId) {
    const preset = findSavedPlaybackQueue(savedQueuePresets.value, presetId)
    if (!preset) return false
    presetEditDraft.value = clonePresetForEdit(preset)
    editingSavedPresetId.value = presetId
    presetEditPendingRangeStart.value = null
    replaceQueue(preset.items, { settings: preset.settings })
    syncAllDraftSegmentsToLiveQueue()
    theaterOpen.value = true
    return true
  }

  function cancelPresetEditDraft() {
    const wasEditing = Boolean(editingSavedPresetId.value)
    editingSavedPresetId.value = null
    presetEditDraft.value = null
    presetEditPendingRangeStart.value = null
    if (wasEditing) {
      items.value = items.value
        .map((entry) => snapshotLiveQueueItemForPersistence(entry))
        .filter(Boolean)
    }
  }

  /**
   * @param {number} itemIndex
   * @param {{ startSeconds: number, endSeconds: number, display?: string }} segment
   * @returns {boolean}
   */
  function addSegmentToPresetEditDraft(itemIndex, segment) {
    if (!presetEditDraft.value) return false
    const normalized = normalizePresetSegment(segment)
    if (!normalized) return false
    const idx = Number(itemIndex)
    const draftItem = presetEditDraft.value.items[idx]
    if (!draftItem) return false
    if (!Array.isArray(draftItem.segments)) draftItem.segments = []
    draftItem.segments.push(normalized)
    applyDraftSegmentsToLiveItem(idx)
    return true
  }

  /**
   * @param {number} itemIndex
   * @param {number} segmentIndex
   * @param {{ startSeconds: number, endSeconds: number }} segment
   * @returns {boolean}
   */
  function updateSegmentInPresetEditDraft(itemIndex, segmentIndex, segment) {
    if (!presetEditDraft.value) return false
    const idx = Number(itemIndex)
    const segIdx = Number(segmentIndex)
    if (!Number.isInteger(idx) || !Number.isInteger(segIdx)) return false
    const draftItem = presetEditDraft.value.items[idx]
    if (!draftItem || !Array.isArray(draftItem.segments)) return false
    if (segIdx < 0 || segIdx >= draftItem.segments.length) return false
    const normalized = normalizePresetSegment({
      startSeconds: segment.startSeconds,
      endSeconds: segment.endSeconds,
    })
    if (!normalized) return false
    draftItem.segments.splice(segIdx, 1, normalized)
    applyDraftSegmentsToLiveItem(idx)
    return true
  }

  /**
   * @returns {import('../lib/saved-playback-queues.js').SavedPlaybackQueue | null}
   */
  function commitPresetEditDraft() {
    if (!presetEditDraft.value) return null
    syncAllDraftSegmentsToLiveQueue()
    const saved = updateSavedQueuePreset(presetEditDraft.value)
    if (!saved) return null
    editingSavedPresetId.value = null
    presetEditDraft.value = null
    presetEditPendingRangeStart.value = null
    cancelPresetEditDraft()
    return saved
  }

  function reloadPresetEditDraftFromStore(presetId) {
    if (editingSavedPresetId.value !== presetId) return
    const preset = findSavedPlaybackQueue(savedQueuePresets.value, presetId)
    if (!preset) return
    presetEditDraft.value = clonePresetForEdit(preset)
    syncAllDraftSegmentsToLiveQueue()
  }

  function onPresetEditCurrentIndexChange() {
    presetEditPendingRangeStart.value = null
    if (editingSavedPresetId.value) {
      applyDraftSegmentsToLiveItem(currentIndex.value)
    }
  }

  function playAt(index) {
    const idx = Number(index)
    if (idx < 0 || idx >= items.value.length) return false
    currentIndex.value = idx
    onPresetEditCurrentIndexChange()
    return true
  }

  function openRandomPlay() {
    cancelPresetEditDraft()
    theaterLayout.value = THEATER_LAYOUT_SINGLE
    orderedQueuePlayback.value = false
    randomPlayOpen.value = true
    theaterOpen.value = true
    return true
  }

  function openTheater(options = {}) {
    randomPlayOpen.value = false
    if (!options.keepEditingSavedPreset) {
      cancelPresetEditDraft()
    }
    theaterLayout.value = THEATER_LAYOUT_SINGLE
    orderedQueuePlayback.value = options.followQueue === true
    if (items.value.length) {
      if (typeof options.startAvid === 'string') {
        const idx = items.value.findIndex(
          (item) => item.avid === options.startAvid.trim().toUpperCase()
        )
        if (idx >= 0) currentIndex.value = idx
      }
      if (currentIndex.value < 0) {
        const playable = findNextPlayableIndex(items.value, 0)
        currentIndex.value = playable >= 0 ? playable : 0
      }
    } else {
      currentIndex.value = -1
    }
    theaterOpen.value = true
    return true
  }

  function closeTheater() {
    theaterOpen.value = false
    randomPlayOpen.value = false
    orderedQueuePlayback.value = false
    theaterLayout.value = THEATER_LAYOUT_SINGLE
    cancelPresetEditDraft()
  }

  /**
   * @returns {boolean}
   */
  function switchToQuadTheater() {
    if (!canUseQuadTheater.value) return false
    randomPlayOpen.value = false
    cancelPresetEditDraft()
    if (items.value.length && currentIndex.value < 0) {
      const playable = findNextPlayableIndex(items.value, 0)
      currentIndex.value = playable >= 0 ? playable : 0
    }
    quadSlotIndices.value = buildInitialQuadSlotIndices(items.value, currentIndex.value)
    theaterLayout.value = THEATER_LAYOUT_QUAD
    theaterOpen.value = true
    return true
  }

  function switchToSingleTheater() {
    theaterLayout.value = THEATER_LAYOUT_SINGLE
    if (currentIndex.value < 0 && items.value.length) {
      const playable = findNextPlayableIndex(items.value, 0)
      currentIndex.value = playable >= 0 ? playable : 0
    }
  }

  /**
   * @param {number} slot
   * @param {number} queueIndex
   * @returns {boolean}
   */
  function setQuadSlot(slot, queueIndex) {
    const slotIndex = Number(slot)
    if (!Number.isInteger(slotIndex) || slotIndex < 0 || slotIndex >= QUAD_SLOT_COUNT) {
      return false
    }
    const next = [...quadSlotIndices.value]
    const target = Number(queueIndex)
    if (target === -1) {
      next[slotIndex] = -1
      quadSlotIndices.value = next
      return true
    }
    if (!Number.isInteger(target) || target < 0 || target >= items.value.length) return false
    if (!items.value[target]?.hasVideo) return false
    for (let i = 0; i < QUAD_SLOT_COUNT; i += 1) {
      if (i !== slotIndex && next[i] === target) next[i] = -1
    }
    next[slotIndex] = target
    quadSlotIndices.value = next
    return true
  }

  /**
   * @param {number} startIndex
   * @returns {boolean}
   */
  function refillQuadSlotsFromQueue(startIndex) {
    if (!items.value.length) return false
    quadSlotIndices.value = buildInitialQuadSlotIndices(items.value, startIndex)
    return true
  }

  /**
   * @param {'ended' | 'error' | 'skip' | 'manual'} reason
   * @returns {boolean} whether moved to another item
   */
  function advanceNext(reason) {
    if (!items.value.length) return false
    if (reason === 'ended' && !autoPlayNext.value) return false
    if (reason === 'error' && !skipOnFailure.value) return false

    const start = currentIndex.value + 1
    const nextPlayable = findNextPlayableIndex(items.value, start)

    if (nextPlayable >= 0) {
      currentIndex.value = nextPlayable
      return true
    }

    if (reason === 'skip' || reason === 'error' || reason === 'ended') {
      return false
    }
    return false
  }

  return {
    items,
    currentIndex,
    theaterOpen,
    randomPlayOpen,
    orderedQueuePlayback,
    theaterLayout,
    quadSlotIndices,
    isQuadTheater,
    canUseQuadTheater,
    playableQueueCount,
    autoPlayNext,
    skipOnFailure,
    playSegmentsOnly,
    randomSegmentPlayback,
    savedQueuePresets,
    editingSavedPresetId,
    presetEditDraft,
    presetEditPendingRangeStart,
    isEditingSavedPreset,
    count,
    savedPresetCount,
    currentItem,
    hasItems,
    enqueue,
    replaceQueue,
    removeAt,
    moveUp,
    moveDown,
    clearQueue,
    playAt,
    openTheater,
    openRandomPlay,
    closeTheater,
    switchToQuadTheater,
    switchToSingleTheater,
    setQuadSlot,
    refillQuadSlotsFromQueue,
    advanceNext,
    saveCurrentQueueAsPreset,
    saveItemsAsPreset,
    loadSavedQueuePreset,
    updateSavedQueuePreset,
    startEditingSavedPreset,
    cancelPresetEditDraft,
    commitPresetEditDraft,
    addSegmentToPresetEditDraft,
    updateSegmentInPresetEditDraft,
    reloadPresetEditDraftFromStore,
    deleteSavedQueuePreset,
    refreshSavedQueuePresets,
    restore,
  }
})

<script setup>
import { ref, watch } from 'vue'
import { resourceApi } from '../../api/index.js'
import {
  extractNoteTimelineMarkers,
  formatSecondsToBracketTimestamp,
  formatTimestampForCopy,
} from '../../lib/timestamps.js'
import {
  formatPresetSegmentDisplay,
  extractPresetSegmentsFromItem,
  normalizeSavedQueueSettings,
  presetSegmentFromLabels,
} from '../../lib/saved-playback-queues.js'
import { usePlaybackQueueStore } from '../../stores/playbackQueue.js'
import { useToastStore } from '../../stores/toast.js'

const props = defineProps({
  show: {
    type: Boolean,
    default: false,
  },
  presetId: {
    type: String,
    default: '',
  },
})

const emit = defineEmits(['update:show', 'saved'])

const queue = usePlaybackQueueStore()
const toastStore = useToastStore()

const draftName = ref('')
const draftSettings = ref({
  autoPlayNext: true,
  skipOnFailure: true,
  playSegmentsOnly: false,
  randomSegmentPlayback: false,
})
const draftItems = ref([])
const draftMeta = ref({ id: '', createdAt: '' })
const saving = ref(false)
const importingAvid = ref('')

function secondsToInputLabel(seconds) {
  return formatTimestampForCopy(formatSecondsToBracketTimestamp(Number(seconds) || 0))
}

function close() {
  emit('update:show', false)
}

function loadDraft() {
  const preset =
    queue.presetEditDraft?.id === props.presetId
      ? queue.presetEditDraft
      : queue.savedQueuePresets.find((p) => p.id === props.presetId)
  if (!preset) return
  draftName.value = preset.name
  draftSettings.value = { ...normalizeSavedQueueSettings(preset.settings) }
  draftMeta.value = { id: preset.id, createdAt: preset.createdAt }
  draftItems.value = preset.items.map((item) => ({
    id: item.id,
    avid: item.avid,
    title: item.title,
    hasVideo: item.hasVideo,
    segmentRows: extractPresetSegmentsFromItem(item).map((seg) => ({
      startLabel: secondsToInputLabel(seg.startSeconds),
      endLabel: secondsToInputLabel(seg.endSeconds),
    })),
  }))
}

watch(
  () => [props.show, props.presetId],
  ([visible]) => {
    if (visible && props.presetId) loadDraft()
  }
)

function moveItem(index, delta) {
  const next = index + delta
  if (next < 0 || next >= draftItems.value.length) return
  const list = [...draftItems.value]
  const [moved] = list.splice(index, 1)
  list.splice(next, 0, moved)
  draftItems.value = list
}

function removeItem(index) {
  if (draftItems.value.length <= 1) {
    toastStore.warning('至少保留一部作品')
    return
  }
  draftItems.value = draftItems.value.filter((_, i) => i !== index)
}

function addSegmentRow(itemIndex) {
  const item = draftItems.value[itemIndex]
  if (!item) return
  item.segmentRows.push({ startLabel: '0:00', endLabel: '0:30' })
}

function removeSegmentRow(itemIndex, rowIndex) {
  const item = draftItems.value[itemIndex]
  if (!item) return
  item.segmentRows = item.segmentRows.filter((_, i) => i !== rowIndex)
}

async function importSegmentsFromNote(itemIndex) {
  const item = draftItems.value[itemIndex]
  if (!item?.avid) return
  importingAvid.value = item.avid
  try {
    const resp = await resourceApi.getMetadata(item.avid, true)
    const markers = extractNoteTimelineMarkers(resp.data?.user_note || '').filter(
      (m) => m.kind === 'range'
    )
    if (!markers.length) {
      toastStore.info('此資源備註沒有區段，請手動輸入')
      return
    }
    item.segmentRows = markers.map((m) => ({
      startLabel: secondsToInputLabel(m.startSeconds),
      endLabel: secondsToInputLabel(m.endSeconds),
    }))
    toastStore.success(`已從備註匯入 ${markers.length} 個區段（可再修改）`)
  } catch {
    toastStore.error('無法讀取備註')
  } finally {
    importingAvid.value = ''
  }
}

function buildSegmentsFromRows(rows) {
  const segments = []
  for (const row of rows || []) {
    const seg = presetSegmentFromLabels(row.startLabel, row.endLabel)
    if (seg) segments.push(seg)
  }
  return segments
}

async function saveDraft() {
  const name = draftName.value.trim()
  if (!name) {
    toastStore.warning('請輸入名稱')
    return
  }
  const items = draftItems.value.map((item) => {
    const segments = buildSegmentsFromRows(item.segmentRows)
    return {
      id: item.id,
      avid: item.avid,
      title: item.title,
      hasVideo: item.hasVideo,
      segments,
    }
  })
  if (!items.length) {
    toastStore.warning('佇列不能為空')
    return
  }
  saving.value = true
  try {
    const saved = queue.updateSavedQueuePreset({
      id: draftMeta.value.id,
      name,
      createdAt: draftMeta.value.createdAt,
      items,
      settings: { ...draftSettings.value },
    })
    if (!saved) {
      toastStore.error('儲存失敗')
      return
    }
    toastStore.success('已更新收藏佇列')
    queue.reloadPresetEditDraftFromStore(saved.id)
    emit('saved', saved)
    close()
  } finally {
    saving.value = false
  }
}

function segmentPreview(row) {
  const seg = presetSegmentFromLabels(row.startLabel, row.endLabel)
  return seg ? formatPresetSegmentDisplay(seg.startSeconds, seg.endSeconds) : '時間無效'
}
</script>

<template>
  <Teleport to="body">
    <div
      v-if="show"
      class="fixed inset-0 z-[10200] flex items-stretch justify-center bg-black/80 p-0 backdrop-blur-sm sm:items-center sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-labelledby="saved-queue-editor-title"
      @click.self="close"
    >
      <div
        class="saved-queue-editor flex h-full w-full max-w-4xl flex-col border-white/10 sm:max-h-[90vh] sm:rounded-2xl sm:border"
        @click.stop
      >
        <header
          class="flex shrink-0 items-center justify-between gap-4 border-b border-white/10 px-5 py-4 sm:px-6"
        >
          <div class="min-w-0">
            <h2 id="saved-queue-editor-title" class="m-0 text-lg font-semibold text-text-primary">
              編輯收藏佇列
            </h2>
            <p class="m-0 mt-1 text-xs text-text-muted">調整播放設定、作品順序與各作品的自訂區段</p>
          </div>
          <button
            type="button"
            class="shrink-0 rounded-lg border border-white/10 bg-primary p-2 text-text-primary transition-colors duration-200 hover:bg-white/5"
            aria-label="關閉"
            @click="close"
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
        </header>

        <div class="min-h-0 flex-1 overflow-y-auto px-5 py-5 sm:px-6">
          <label class="block max-w-xl">
            <span class="mb-1.5 block text-xs font-medium uppercase tracking-wider text-text-muted"
              >名稱</span
            >
            <input
              v-model="draftName"
              type="text"
              maxlength="80"
              class="w-full rounded-lg border border-white/10 bg-secondary px-3 py-2 text-sm text-text-primary focus:outline-none focus:ring-2 focus:ring-accent-primary/40"
            />
          </label>

          <fieldset class="mt-6">
            <legend class="mb-2 text-xs font-medium uppercase tracking-wider text-text-muted">
              播放設定
            </legend>
            <div class="grid gap-2 sm:grid-cols-3">
              <label
                class="flex cursor-pointer items-center justify-between gap-3 rounded-xl border border-white/10 bg-primary p-3 transition-colors duration-200 hover:border-white/20"
              >
                <span class="min-w-0">
                  <span class="block text-sm font-medium text-text-primary">只播放區段</span>
                  <span class="mt-0.5 block text-xs text-text-muted"
                    >無自訂區段時用備註；皆無則播整部</span
                  >
                </span>
                <input v-model="draftSettings.playSegmentsOnly" type="checkbox" class="shrink-0" />
              </label>
              <label
                class="flex cursor-pointer items-center justify-between gap-3 rounded-xl border border-white/10 bg-primary p-3 transition-colors duration-200 hover:border-white/20"
              >
                <span class="min-w-0">
                  <span class="block text-sm font-medium text-text-primary">自動連播</span>
                  <span class="mt-0.5 block text-xs text-text-muted">完成後播放下一部</span>
                </span>
                <input v-model="draftSettings.autoPlayNext" type="checkbox" class="shrink-0" />
              </label>
              <label
                class="flex cursor-pointer items-center justify-between gap-3 rounded-xl border border-white/10 bg-primary p-3 transition-colors duration-200 hover:border-white/20"
              >
                <span class="min-w-0">
                  <span class="block text-sm font-medium text-text-primary">自動跳過</span>
                  <span class="mt-0.5 block text-xs text-text-muted">播放失敗時繼續佇列</span>
                </span>
                <input v-model="draftSettings.skipOnFailure" type="checkbox" class="shrink-0" />
              </label>
              <label
                class="flex cursor-pointer items-center justify-between gap-3 rounded-xl border border-white/10 bg-primary p-3 transition-colors duration-200 hover:border-white/20 sm:col-span-3"
              >
                <span class="min-w-0">
                  <span class="block text-sm font-medium text-text-primary">隨機區間</span>
                  <span class="mt-0.5 block text-xs text-text-muted"
                    >至少 3 個區段時跨片隨機跳轉（單格劇院）</span
                  >
                </span>
                <input
                  v-model="draftSettings.randomSegmentPlayback"
                  type="checkbox"
                  class="shrink-0"
                />
              </label>
            </div>
          </fieldset>

          <p
            class="mt-6 mb-3 rounded-lg border border-white/10 bg-primary px-3 py-2.5 text-xs leading-relaxed text-text-muted"
          >
            建議在播放器按「收藏的佇列」旁鉛筆圖示，<strong class="font-medium text-text-secondary"
              >邊看邊用區段起點／終點</strong
            >新增（與備註無關）。此處可調整排序、名稱，或手動輸入時間。
          </p>

          <ol class="m-0 list-none space-y-4 p-0">
            <li
              v-for="(item, itemIndex) in draftItems"
              :key="item.id"
              class="rounded-xl border border-white/10 bg-primary p-4"
            >
              <div class="flex items-start gap-3">
                <span
                  class="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-secondary text-xs font-semibold text-text-muted"
                >
                  {{ itemIndex + 1 }}
                </span>
                <div class="min-w-0 flex-1">
                  <span class="block text-xs font-medium text-accent-primary">{{ item.avid }}</span>
                  <span class="block truncate text-sm text-text-secondary">{{ item.title }}</span>
                </div>
                <div class="flex shrink-0 items-center gap-1">
                  <button
                    type="button"
                    class="rounded-lg p-1.5 text-text-muted hover:bg-white/10 disabled:opacity-30"
                    :disabled="itemIndex === 0"
                    aria-label="上移"
                    @click="moveItem(itemIndex, -1)"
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
                    class="rounded-lg p-1.5 text-text-muted hover:bg-white/10 disabled:opacity-30"
                    :disabled="itemIndex >= draftItems.length - 1"
                    aria-label="下移"
                    @click="moveItem(itemIndex, 1)"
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
                    class="rounded-lg p-1.5 text-text-muted hover:bg-white/10 hover:text-accent-danger"
                    aria-label="移除"
                    @click="removeItem(itemIndex)"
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

              <div class="mt-4 border-t border-white/10 pt-4">
                <div class="mb-3 flex flex-wrap items-center justify-between gap-2">
                  <span class="text-xs font-semibold uppercase tracking-wider text-text-muted"
                    >自訂區段</span
                  >
                  <div class="flex flex-wrap gap-2">
                    <button
                      type="button"
                      class="rounded-lg border border-white/10 px-2 py-1 text-xs text-text-primary hover:bg-white/5 disabled:opacity-50"
                      :disabled="importingAvid === item.avid"
                      @click="importSegmentsFromNote(itemIndex)"
                    >
                      從備註匯入
                    </button>
                    <button
                      type="button"
                      class="rounded-lg border border-white/10 px-2 py-1 text-xs text-text-primary hover:bg-white/5"
                      @click="addSegmentRow(itemIndex)"
                    >
                      新增區段
                    </button>
                  </div>
                </div>
                <p v-if="!item.segmentRows.length" class="m-0 text-xs text-text-muted">尚未設定</p>
                <ul v-else class="m-0 list-none space-y-2 p-0">
                  <li
                    v-for="(row, rowIndex) in item.segmentRows"
                    :key="rowIndex"
                    class="rounded-lg border border-white/10 bg-primary/50 p-2"
                  >
                    <div class="flex flex-wrap items-end gap-2">
                      <label class="min-w-[5.5rem] flex-1">
                        <span class="mb-1 block text-[0.65rem] text-text-muted">起點</span>
                        <input
                          v-model="row.startLabel"
                          type="text"
                          placeholder="12:34"
                          class="w-full rounded-md border border-white/10 bg-secondary px-2 py-1 text-xs text-text-primary"
                        />
                      </label>
                      <label class="min-w-[5.5rem] flex-1">
                        <span class="mb-1 block text-[0.65rem] text-text-muted">終點</span>
                        <input
                          v-model="row.endLabel"
                          type="text"
                          placeholder="15:00"
                          class="w-full rounded-md border border-white/10 bg-secondary px-2 py-1 text-xs text-text-primary"
                        />
                      </label>
                      <button
                        type="button"
                        class="rounded p-1 text-text-muted hover:text-accent-danger"
                        aria-label="刪除區段"
                        @click="removeSegmentRow(itemIndex, rowIndex)"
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
                    <p class="m-0 mt-1 text-[0.65rem] text-text-muted">{{ segmentPreview(row) }}</p>
                  </li>
                </ul>
              </div>
            </li>
          </ol>
        </div>

        <footer
          class="flex shrink-0 items-center justify-between gap-4 border-t border-white/10 px-5 py-4 sm:px-6"
        >
          <span class="text-xs text-text-muted">共 {{ draftItems.length }} 部作品</span>
          <div class="flex items-center gap-2">
            <button
              type="button"
              class="rounded-lg border border-white/10 px-4 py-2 text-sm text-text-primary hover:bg-white/5"
              @click="close"
            >
              取消
            </button>
            <button
              type="button"
              class="rounded-lg bg-accent-primary px-4 py-2 text-sm text-white hover:bg-opacity-80 disabled:opacity-50"
              :disabled="saving"
              @click="saveDraft"
            >
              {{ saving ? '儲存中…' : '儲存' }}
            </button>
          </div>
        </footer>
      </div>
    </div>
  </Teleport>
</template>

<style scoped>
.saved-queue-editor {
  background: var(--bg-secondary);
  box-shadow: var(--shadow-2xl);
}
</style>

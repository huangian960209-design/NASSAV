<script setup>
import { computed, onMounted, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import { resourceApi } from '../api'
import ConfirmDialog from '../components/ConfirmDialog.vue'
import EmptyState from '../components/EmptyState.vue'
import LoadingSpinner from '../components/LoadingSpinner.vue'
import ResourceCard from '../components/ResourceCard.vue'
import { savedQueuePresetSummary } from '../lib/saved-playback-queues.js'
import { usePlaybackQueueStore } from '../stores/playbackQueue.js'
import { useToastStore } from '../stores/toast.js'

const props = defineProps({
  presetId: {
    type: String,
    required: true,
  },
})

const router = useRouter()
const toastStore = useToastStore()
const playbackQueue = usePlaybackQueueStore()

const loading = ref(true)
const leaving = ref(false)
const entries = ref([])
const showDeleteConfirm = ref(false)

const preset = computed(
  () => playbackQueue.savedQueuePresets.find((item) => item.id === props.presetId) || null
)

const summary = computed(() => (preset.value ? savedQueuePresetSummary(preset.value) : ''))

function fallbackResource(item) {
  return {
    avid: item.avid,
    original_title: item.title || item.avid,
    translated_title: item.title || '',
    has_video: Boolean(item.hasVideo),
    genres: [],
  }
}

async function resolveResource(item) {
  const fallback = fallbackResource(item)
  try {
    const response = await resourceApi.getList({
      search: item.avid,
      page: 1,
      page_size: 8,
    })
    const rows = Array.isArray(response?.data) ? response.data : []
    const avid = String(item.avid || '')
      .trim()
      .toUpperCase()
    const match = rows.find(
      (row) =>
        String(row?.avid || '')
          .trim()
          .toUpperCase() === avid
    )
    return match || fallback
  } catch {
    return fallback
  }
}

async function loadDetail() {
  loading.value = true
  playbackQueue.refreshSavedQueuePresets()
  const current = playbackQueue.savedQueuePresets.find((item) => item.id === props.presetId)
  if (!current) {
    entries.value = []
    loading.value = false
    return
  }
  entries.value = await Promise.all(
    current.items.map(async (item) => ({
      avid: item.avid,
      segmentCount: item.segments?.length || 0,
      resource: await resolveResource(item),
    }))
  )
  loading.value = false
}

function goBack() {
  router.push({ name: 'Collections' })
}

function playPreset() {
  if (!playbackQueue.loadSavedQueuePreset(props.presetId)) {
    toastStore.error('找不到此佇列')
    playbackQueue.refreshSavedQueuePresets()
    return
  }
  playbackQueue.openTheater()
  toastStore.success('已依佇列順序開始播放')
}

function confirmDelete() {
  if (!playbackQueue.deleteSavedQueuePreset(props.presetId)) {
    toastStore.error('找不到此收藏')
    showDeleteConfirm.value = false
    return
  }
  leaving.value = true
  showDeleteConfirm.value = false
  toastStore.success('已刪除本機佇列')
  router.push({ name: 'Collections' })
}

watch(
  () => props.presetId,
  () => loadDetail()
)

onMounted(loadDetail)
</script>

<template>
  <div class="animate-[fadeIn_0.5s_ease] pb-6 pt-2 md:px-6">
    <button class="tw-back-btn mb-8" type="button" @click="goBack">
      <svg class="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
        <path
          stroke-linecap="round"
          stroke-linejoin="round"
          stroke-width="2"
          d="M19 12H5M12 5l-7 7 7 7"
        />
      </svg>
      返回收藏
    </button>

    <LoadingSpinner v-if="loading || leaving" size="large" text="載入佇列中…" />

    <template v-else-if="preset">
      <section class="mb-8 rounded-2xl border border-white/10 bg-secondary p-5">
        <div class="flex flex-col gap-5 lg:flex-row lg:items-start lg:justify-between">
          <div class="min-w-0">
            <p class="text-xs font-medium text-muted">本機佇列</p>
            <h1 class="mt-1 break-words text-xl font-bold text-primary sm:text-2xl">{{ preset.name }}</h1>
            <p class="mt-3 text-sm text-muted">
              共 {{ preset.items.length }} 部
              <span v-if="summary"> · {{ summary }}</span>
            </p>
            <p class="mt-2 text-sm text-secondary">只存在這台裝置，保留播放順序與自訂區段。</p>
          </div>
          <div class="flex w-full flex-col gap-2 sm:w-auto sm:flex-row sm:flex-wrap sm:justify-end">
            <button
              type="button"
              class="tw-btn-primary w-full justify-center px-6 sm:min-w-36 sm:w-auto"
              @click="playPreset"
            >
              <svg class="h-4 w-4" fill="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                <path d="M8 5.14v13.72a1 1 0 0 0 1.5.86l11-6.86a1 1 0 0 0 0-1.72l-11-6.86A1 1 0 0 0 8 5.14z" />
              </svg>
              依序播放
            </button>
            <button
              type="button"
              class="tw-btn-settings-danger-soft w-full justify-center px-6 sm:min-w-36 sm:w-auto"
              @click="showDeleteConfirm = true"
            >
              <svg class="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                <path
                  stroke-linecap="round"
                  stroke-linejoin="round"
                  stroke-width="2"
                  d="M4 7h16M9 7V5h6v2M8 7l1 13h6l1-13"
                />
              </svg>
              刪除佇列
            </button>
          </div>
        </div>
      </section>

      <section>
        <h2 class="mb-4 text-base font-semibold text-primary">播放順序</h2>
        <div class="resource-card-grid">
          <div
            v-for="(entry, index) in entries"
            :key="`${entry.avid}-${index}`"
            class="min-w-0"
          >
            <ResourceCard :resource="entry.resource" cover-size="medium" />
            <p class="mt-2 flex items-center gap-2 text-xs text-muted">
              <span class="rounded-md border border-white/10 bg-secondary px-1.5 py-0.5 text-secondary">
                {{ index + 1 }}
              </span>
              <span>{{ entry.segmentCount ? `自訂區段 ${entry.segmentCount} 段` : '整部' }}</span>
            </p>
          </div>
        </div>
      </section>
    </template>

    <EmptyState v-else title="找不到本機佇列" description="此佇列可能已從這台裝置刪除。" />

    <ConfirmDialog
      v-model:show="showDeleteConfirm"
      title="刪除本機佇列"
      message="確定要刪除此佇列嗎？只會移除這台裝置上的記錄，資源本身不會被刪除。"
      type="danger"
      confirm-text="刪除"
      cancel-text="取消"
      @confirm="confirmDelete"
    />
  </div>
</template>

<script setup>
import { computed, onMounted, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import { collectionsApi } from '../api'
import ConfirmDialog from '../components/ConfirmDialog.vue'
import EmptyState from '../components/EmptyState.vue'
import LoadingSpinner from '../components/LoadingSpinner.vue'
import ResourceCard from '../components/ResourceCard.vue'
import XVideoCard from '../components/XVideoCard.vue'
import { relatedWorkToQueuePayload } from '../lib/related-recommendations.js'
import { usePlaybackQueueStore } from '../stores/playbackQueue.js'
import { useToastStore } from '../stores/toast.js'

const props = defineProps({
  collectionId: {
    type: [String, Number],
    required: true,
  },
})

const router = useRouter()
const toastStore = useToastStore()
const playbackQueue = usePlaybackQueueStore()

const loading = ref(true)
const collection = ref(null)
const items = ref([])
const showDeleteConfirm = ref(false)
const deleting = ref(false)

const workEntries = computed(() => items.value.filter((entry) => entry.resource && !isClipEntry(entry)))
const clipEntries = computed(() => items.value.filter((entry) => entry.resource && isClipEntry(entry)))
const summaryLabel = computed(() => {
  const parts = []
  if (workEntries.value.length) parts.push(`整部 ${workEntries.value.length}`)
  if (clipEntries.value.length) parts.push(`精華 ${clipEntries.value.length}`)
  return parts.join(' · ') || '尚無內容'
})

async function loadDetail() {
  loading.value = true
  try {
    const response = await collectionsApi.getDetail(props.collectionId)
    collection.value = response.data?.collection || null
    items.value = Array.isArray(response.data?.items) ? response.data.items : []
  } catch (err) {
    toastStore.error(err?.message || '無法載入清單')
    collection.value = null
    items.value = []
  } finally {
    loading.value = false
  }
}

function goBack() {
  router.push({ name: 'Collections' })
}

function formatClipClock(seconds) {
  const total = Math.max(0, Math.floor(Number(seconds) || 0))
  const hours = Math.floor(total / 3600)
  const minutes = Math.floor((total % 3600) / 60)
  const remain = total % 60
  if (hours) {
    return `${hours}:${String(minutes).padStart(2, '0')}:${String(remain).padStart(2, '0')}`
  }
  return `${minutes}:${String(remain).padStart(2, '0')}`
}

function isClipEntry(entry) {
  const start = Number(entry?.clip_start)
  const end = Number(entry?.clip_end)
  return Number.isFinite(start) && Number.isFinite(end) && end > start
}

function clipRangeLabel(entry) {
  if (!isClipEntry(entry)) return ''
  return `${formatClipClock(entry.clip_start)}–${formatClipClock(entry.clip_end)}`
}

function isXResource(resource) {
  return resource?.media_kind === 'x' || /^x:/i.test(String(resource?.avid || ''))
}

function xCardVideo(resource) {
  return {
    id: resource?.x_video_id,
    title: resource?.title || resource?.translated_title || '',
    has_cover: Boolean(resource?.has_cover),
    file_exists: resource?.file_exists !== false && resource?.has_video !== false,
    duration: resource?.duration,
    creators: Array.isArray(resource?.creators) ? resource.creators : [],
    rating: Number(resource?.rating) || 0,
    is_favorite: Boolean(resource?.is_favorite),
    relative_path: resource?.relative_path || '',
  }
}

function entryQueuePayload(entry) {
  const resource = entry?.resource
  if (!resource) return null
  const base = isXResource(resource)
    ? {
        avid: resource.avid,
        title: resource.title || resource.translated_title || resource.avid,
        has_video: resource.has_video,
        file_exists: resource.has_video,
        mediaKind: 'x',
        xVideoId: resource.x_video_id,
        playbackUrl: resource.playback_url,
      }
    : relatedWorkToQueuePayload(resource)
  if (!isClipEntry(entry)) return base
  return {
    ...base,
    segments: [
      {
        startSeconds: Number(entry.clip_start),
        endSeconds: Number(entry.clip_end),
      },
    ],
  }
}

function collectionQueuePayloads(entries = items.value) {
  return entries.map((entry) => entryQueuePayload(entry)).filter(Boolean)
}

function enqueueAll() {
  const payloads = collectionQueuePayloads()
  const added = playbackQueue.enqueue(payloads)
  if (added > 0) {
    toastStore.success(`已追加 ${added} 項到播放佇列`)
  } else {
    toastStore.info('沒有可加入的項目')
  }
}

function playInOrder() {
  const payloads = collectionQueuePayloads()
  const loaded = playbackQueue.replaceQueue(payloads)
  if (loaded > 0) {
    playbackQueue.openTheater({ followQueue: true })
    toastStore.success(`已依清單順序載入 ${loaded} 項`)
  } else {
    toastStore.info('清單是空的')
  }
}

function saveCollectionAsQueuePreset() {
  const name = String(collection.value?.name || '').trim() || '收藏清單'
  const payloads = collectionQueuePayloads()
  const preset = playbackQueue.saveItemsAsPreset(name, payloads)
  if (preset) {
    toastStore.success(`已存成本機佇列「${preset.name}」`)
  } else {
    toastStore.info('清單是空的，無法儲存')
  }
}

function enqueueDownloadedOnly() {
  const payloads = collectionQueuePayloads(items.value.filter((entry) => entry.resource?.has_video))
  const added = playbackQueue.enqueue(payloads)
  if (added > 0) {
    toastStore.success(`已追加 ${added} 項已下載內容`)
  } else {
    toastStore.info('清單中沒有已下載項目')
  }
}

async function confirmDeleteCollection() {
  deleting.value = true
  try {
    await collectionsApi.delete(props.collectionId)
    toastStore.success('清單已刪除')
    router.push({ name: 'Collections' })
  } catch (err) {
    toastStore.error(err?.message || '刪除失敗')
  } finally {
    deleting.value = false
    showDeleteConfirm.value = false
  }
}

watch(
  () => props.collectionId,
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

    <LoadingSpinner v-if="loading" size="large" text="載入清單中…" />

    <template v-else-if="collection">
      <section class="mb-8 rounded-2xl border border-white/10 bg-secondary p-5">
        <div class="flex flex-col gap-5 lg:flex-row lg:items-start lg:justify-between">
          <div class="min-w-0">
            <p class="text-xs font-medium text-muted">作品清單</p>
            <h1 class="mt-1 break-words text-xl font-bold text-primary sm:text-2xl">
              {{ collection.name }}
            </h1>
            <p v-if="collection.description" class="mt-2 text-sm text-secondary">
              {{ collection.description }}
            </p>
            <p class="mt-3 text-sm text-muted">{{ summaryLabel }}</p>
          </div>
          <div class="flex w-full flex-col gap-2 sm:w-auto sm:items-end">
            <div class="flex w-full flex-col gap-2 sm:w-auto sm:flex-row sm:flex-wrap sm:justify-end">
              <button
                type="button"
                class="tw-btn-primary w-full justify-center px-6 sm:min-w-36 sm:w-auto"
                @click="playInOrder"
              >
                <svg class="h-4 w-4" fill="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                  <path d="M8 5.14v13.72a1 1 0 0 0 1.5.86l11-6.86a1 1 0 0 0 0-1.72l-11-6.86A1 1 0 0 0 8 5.14z" />
                </svg>
                依序播放
              </button>
              <button
                type="button"
                class="tw-btn-muted w-full justify-center px-6 sm:min-w-36 sm:w-auto"
                @click="enqueueAll"
              >
                <svg class="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                  <path
                    stroke-linecap="round"
                    stroke-linejoin="round"
                    stroke-width="2"
                    d="M12 5v14M5 12h14"
                  />
                </svg>
                追加到佇列
              </button>
            </div>
            <div class="flex w-full flex-col gap-2 sm:w-auto sm:flex-row sm:flex-wrap sm:justify-end">
              <button
                type="button"
                class="tw-btn-muted w-full justify-center px-6 sm:min-w-36 sm:w-auto"
                @click="enqueueDownloadedOnly"
              >
                <svg class="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                  <path
                    stroke-linecap="round"
                    stroke-linejoin="round"
                    stroke-width="2"
                    d="M4 16v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2M7 10l5 5 5-5M12 15V3"
                  />
                </svg>
                只加入已下載
              </button>
              <button
                type="button"
                class="tw-btn-muted w-full justify-center px-6 sm:min-w-36 sm:w-auto"
                @click="saveCollectionAsQueuePreset"
              >
                <svg class="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                  <path
                    stroke-linecap="round"
                    stroke-linejoin="round"
                    stroke-width="2"
                    d="M6 4h12v16l-6-3-6 3V4z"
                  />
                </svg>
                存成本機佇列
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
                刪除清單
              </button>
            </div>
          </div>
        </div>
        <p class="mt-4 text-xs text-muted">播放依照加入順序。精華只播該段，整部則從頭播放。</p>
      </section>

      <EmptyState
        v-if="workEntries.length === 0 && clipEntries.length === 0"
        title="清單是空的"
        description="在資源或 X 詳情頁加入整部作品，或在劇院收藏精華片段。兩邊使用同一份清單。"
      />

      <section v-if="workEntries.length" class="mb-10">
        <h2 class="mb-4 text-base font-semibold text-primary">整部作品</h2>
        <div class="resource-card-grid">
          <template v-for="entry in workEntries" :key="entry.id || entry.resource.avid">
            <XVideoCard v-if="isXResource(entry.resource)" :video="xCardVideo(entry.resource)" />
            <ResourceCard v-else :resource="entry.resource" cover-size="medium" />
          </template>
        </div>
      </section>

      <section v-if="clipEntries.length">
        <h2 class="mb-4 text-base font-semibold text-primary">精華片段</h2>
        <div class="resource-card-grid">
          <div v-for="entry in clipEntries" :key="entry.id || clipRangeLabel(entry)" class="min-w-0">
            <XVideoCard v-if="isXResource(entry.resource)" :video="xCardVideo(entry.resource)" />
            <ResourceCard v-else :resource="entry.resource" cover-size="medium" />
            <p class="mt-2 flex items-center gap-2 text-xs text-muted">
              <span class="rounded-md border border-white/10 bg-secondary px-1.5 py-0.5 text-secondary">
                精華
              </span>
              <span>{{ clipRangeLabel(entry) }}</span>
            </p>
          </div>
        </div>
      </section>
    </template>

    <EmptyState v-else title="找不到清單" description="此清單可能已被刪除。" />

    <ConfirmDialog
      v-model:show="showDeleteConfirm"
      title="刪除收藏清單"
      message="確定要刪除此清單嗎？資源本身不會被刪除。"
      type="danger"
      confirm-text="刪除"
      cancel-text="取消"
      @confirm="confirmDeleteCollection"
    />
  </div>
</template>

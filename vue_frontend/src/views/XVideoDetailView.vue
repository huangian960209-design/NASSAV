<script setup>
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import AddToCollectionMenu from '../components/AddToCollectionMenu.vue'
import ConfirmDialog from '../components/ConfirmDialog.vue'
import LoadingSpinner from '../components/LoadingSpinner.vue'
import StarRatingInput from '../components/StarRatingInput.vue'
import { xVideoApi } from '../api'
import { useToastStore } from '../stores/toast'
import '../styles/x-video-detail.css'
import { usePlaybackInsights } from '../composables/usePlaybackInsights.js'

const props = defineProps({
  videoId: {
    type: String,
    required: true,
  },
})

const router = useRouter()
const toastStore = useToastStore()
const video = ref(null)
const title = ref('')
const creatorText = ref('')
const tagText = ref('')
const note = ref('')
const rating = ref(0)
const favorite = ref(false)
const watched = ref(false)
const editing = ref(false)
const saving = ref(false)
const showDelete = ref(false)
const player = ref(null)
usePlaybackInsights(() => `x:${props.videoId}`, player)
const coverInput = ref(null)
const coverVersion = ref(0)
let progressTimer = null
let watchCounted = false
let seeked = false

const videoWidth = ref(0)
const videoHeight = ref(0)
const coverWidth = ref(0)
const coverHeight = ref(0)

const streamUrl = computed(() => (video.value ? xVideoApi.streamUrl(video.value.id) : ''))
const coverUrl = computed(() => {
  if (!video.value?.has_cover) return ''
  return xVideoApi.coverUrl(video.value.id, coverVersion.value)
})
const orientationKnown = computed(() => videoWidth.value > 0 && videoHeight.value > 0)
const aspectRatio = computed(() =>
  orientationKnown.value ? videoWidth.value / videoHeight.value : 16 / 9
)
const layout = computed(() =>
  aspectRatio.value >= 1.25 ? 'landscape' : aspectRatio.value <= 0.8 ? 'portrait' : 'square'
)
const coverIsPortrait = computed(() => coverWidth.value > 0 && coverHeight.value > coverWidth.value)
const orientationLabel = computed(() => {
  if (!orientationKnown.value) return ''
  return { landscape: '橫式', portrait: '直式', square: '近正方形' }[layout.value]
})
const durationLabel = computed(() => formatClock(video.value?.duration))
const fileSizeLabel = computed(() => formatFileSize(video.value?.file_size))

const fieldClass =
  'rounded-lg border border-white/10 bg-bg-primary px-3 py-2 text-text-primary outline-none transition-colors duration-200 focus:border-accent-primary'
const actionButtonClass =
  'inline-flex min-h-12 min-w-0 items-center justify-center gap-2 rounded-lg border px-3 text-sm shadow-sm transition-colors duration-200'

function formatClock(seconds) {
  const total = Number(seconds)
  if (!Number.isFinite(total) || total <= 0) return ''
  const hours = Math.floor(total / 3600)
  const minutes = Math.floor((total % 3600) / 60)
  const remain = Math.floor(total % 60)
  if (hours > 0) {
    return `${hours}:${String(minutes).padStart(2, '0')}:${String(remain).padStart(2, '0')}`
  }
  return `${minutes}:${String(remain).padStart(2, '0')}`
}

function formatFileSize(bytes) {
  const size = Number(bytes)
  if (!Number.isFinite(size) || size <= 0) return ''
  if (size < 1024) return `${size} B`
  if (size < 1024 * 1024) return `${(size / 1024).toFixed(1)} KB`
  if (size < 1024 * 1024 * 1024) return `${(size / 1024 / 1024).toFixed(1)} MB`
  return `${(size / 1024 / 1024 / 1024).toFixed(2)} GB`
}

function resetFrameSize() {
  videoWidth.value = 0
  videoHeight.value = 0
  coverWidth.value = 0
  coverHeight.value = 0
}

function splitNames(value) {
  return value
    .split(/[,，、\n]/)
    .map((item) => item.trim())
    .filter(Boolean)
}

function applyVideo(data) {
  video.value = data
  title.value = data.title || ''
  creatorText.value = (data.creators || []).map((item) => item.name).join('、')
  tagText.value = (data.tags || []).map((item) => item.name).join('、')
  note.value = data.user_note || ''
  rating.value = Number(data.rating || 0)
  favorite.value = Boolean(data.is_favorite)
  watched.value = Boolean(data.watched)
}

async function load() {
  editing.value = false
  seeked = false
  watchCounted = false
  resetFrameSize()
  const result = await xVideoApi.get(props.videoId)
  applyVideo(result.data)
  videoWidth.value = Number(result.data.video_width || result.data.width) || 0
  videoHeight.value = Number(result.data.video_height || result.data.height) || 0
}

function goBack() {
  if (window.history.state?.back) router.back()
  else router.push({ name: 'XVideos' })
}

function onVideoMetadata() {
  if (player.value) {
    videoWidth.value = player.value.videoWidth || 0
    videoHeight.value = player.value.videoHeight || 0
  }
  seekToProgress()
}

function onCoverLoad(event) {
  coverWidth.value = event.target?.naturalWidth || 0
  coverHeight.value = event.target?.naturalHeight || 0
}

function captureCover(element) {
  if (element?.complete) onCoverLoad({ target: element })
}

function seekToProgress() {
  if (seeked || !player.value || !video.value) return
  const position = Number(video.value.playback_position_seconds || 0)
  if (position > 0 && player.value.duration && position < player.value.duration - 1) {
    player.value.currentTime = position
  }
  seeked = true
}

async function sendProgress(extra = {}) {
  if (!video.value || !player.value) return
  const position = Math.floor(player.value.currentTime || 0)
  try {
    const result = await xVideoApi.progress(video.value.id, {
      playback_position_seconds: position,
      client_updated_at: Date.now(),
      ...extra,
    })
    if (result.data) {
      video.value.playback_position_seconds = result.data.playback_position_seconds
      video.value.watched = result.data.watched
      video.value.watch_count = result.data.watch_count
      watched.value = Boolean(result.data.watched)
    }
  } catch {
    // 進度寫入失敗時保留播放，下次暫停再試。
  }
}

function onPlay() {
  if (!watchCounted) {
    watchCounted = true
    sendProgress({ increment_watch_count: true })
  }
  clearInterval(progressTimer)
  progressTimer = setInterval(() => sendProgress(), 8000)
}

function onPause() {
  clearInterval(progressTimer)
  sendProgress()
}

async function save() {
  if (!video.value || saving.value) return
  saving.value = true
  try {
    const result = await xVideoApi.update(video.value.id, {
      title: title.value.trim(),
      creators: splitNames(creatorText.value),
      tags: splitNames(tagText.value),
      user_note: note.value,
      rating: rating.value,
      is_favorite: favorite.value,
      watched: watched.value,
    })
    applyVideo(result.data)
    toastStore.success('已儲存')
  } catch (error) {
    toastStore.error(error.message || '儲存失敗')
  } finally {
    saving.value = false
  }
}

async function onCoverSelected(event) {
  const file = event.target.files?.[0]
  event.target.value = ''
  if (!file || !video.value) return
  try {
    const result = await xVideoApi.uploadCover(video.value.id, file)
    applyVideo(result.data)
    coverVersion.value = Date.now()
    toastStore.success('封面已更新')
  } catch (error) {
    toastStore.error(error.message || '封面上傳失敗')
  }
}

async function removeCover() {
  if (!video.value) return
  try {
    const result = await xVideoApi.deleteCover(video.value.id)
    applyVideo(result.data)
    coverVersion.value = Date.now()
  } catch (error) {
    toastStore.error(error.message || '無法移除封面')
  }
}

async function confirmDelete() {
  showDelete.value = false
  try {
    await xVideoApi.remove(video.value.id)
    toastStore.success('已刪除影片檔與資料庫紀錄')
    router.push('/x')
  } catch (error) {
    toastStore.error(error.message || '移除失敗')
  }
}

watch(coverUrl, (url) => {
  if (!url) {
    coverWidth.value = 0
    coverHeight.value = 0
  }
})

watch(
  () => props.videoId,
  () => {
    load().catch((error) => toastStore.error(error.message || '無法載入影片'))
  },
  { immediate: true }
)

onBeforeUnmount(() => {
  clearInterval(progressTimer)
  if (player.value) {
    sendProgress()
    player.value.pause()
    player.value.removeAttribute('src')
    player.value.load()
  }
})
</script>

<template>
  <div
    v-if="video"
    class="x-detail"
    :data-layout="layout"
    :style="{ '--video-ratio': aspectRatio }"
  >
    <button type="button" class="tw-back-btn mb-6" @click="goBack">
      <svg class="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
        <path
          stroke-linecap="round"
          stroke-linejoin="round"
          stroke-width="2"
          d="M19 12H5M12 5l-7 7 7 7"
        />
      </svg>
      返回
    </button>

    <div class="x-detail-grid">
      <section class="x-detail-media flex min-w-0 flex-col gap-4">
        <div
          class="x-detail-player flex justify-center overflow-hidden rounded-2xl bg-bg-primary shadow-lg"
        >
          <video
            v-if="video.file_exists"
            ref="player"
            class="x-detail-video"
            controls
            :src="streamUrl"
            @loadedmetadata="onVideoMetadata"
            @play="onPlay"
            @pause="onPause"
            @ended="onPause"
          />
          <div
            v-else
            class="flex aspect-video w-full items-center justify-center px-6 text-center text-sm text-text-muted"
          >
            影片檔已不在資料夾，紀錄仍保留。把檔案放回原路徑後再掃描。
          </div>
        </div>

        <div class="x-detail-actions">
          <button
            type="button"
            :class="[
              actionButtonClass,
              favorite
                ? 'border-accent-primary/40 bg-accent-primary/15 text-accent-primary hover:bg-accent-primary/20'
                : 'border-[var(--border-color)] bg-[var(--bg-secondary)] text-text-primary hover:bg-[var(--bg-white-8)]',
            ]"
            :aria-label="favorite ? '已喜歡' : '喜歡'"
            :title="favorite ? '已喜歡' : '喜歡'"
            @click="favorite = !favorite"
          >
            <svg v-if="favorite" class="h-5 w-5" fill="currentColor" viewBox="0 0 24 24">
              <path
                d="M12 21.35l-1.45-1.32C5.4 15.36 2 12.28 2 8.5 2 5.42 4.42 3 7.5 3c1.74 0 3.41.81 4.5 2.09C13.09 3.81 14.76 3 16.5 3 19.58 3 22 5.42 22 8.5c0 3.78-3.4 6.86-8.55 11.54L12 21.35z"
              />
            </svg>
            <svg v-else class="h-5 w-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path
                stroke-linecap="round"
                stroke-linejoin="round"
                stroke-width="2"
                d="M4.318 6.318a4.5 4.5 0 000 6.364L12 20.364l7.682-7.682a4.5 4.5 0 00-6.364-6.364L12 7.636l-1.318-1.318a4.5 4.5 0 00-6.364 0z"
              />
            </svg>
            <span class="text-sm font-medium">{{ favorite ? '已喜歡' : '喜歡' }}</span>
          </button>
          <AddToCollectionMenu v-if="video.id" :avid="`x:${video.id}`" />
          <button
            type="button"
            :class="[
              actionButtonClass,
              watched
                ? 'border-[color-mix(in_srgb,var(--accent-success)_45%,transparent)] bg-[color-mix(in_srgb,var(--accent-success)_16%,transparent)] text-[var(--accent-success)] hover:bg-[color-mix(in_srgb,var(--accent-success)_24%,transparent)]'
                : 'border-[var(--border-color)] bg-[var(--bg-secondary)] text-text-primary hover:bg-[var(--bg-white-8)]',
            ]"
            :aria-label="watched ? '已觀看' : '標記觀看'"
            :title="watched ? '已觀看' : '標記觀看'"
            @click="watched = !watched"
          >
            <svg v-if="watched" class="h-5 w-5" fill="currentColor" viewBox="0 0 24 24">
              <path
                d="M12 4.5C7 4.5 2.73 7.61 1 12c1.73 4.39 6 7.5 11 7.5s9.27-3.11 11-7.5c-1.73-4.39-6-7.5-11-7.5zM12 17c-2.76 0-5-2.24-5-5s2.24-5 5-5 5 2.24 5 5-2.24 5-5 5zm0-8c-1.66 0-3 1.34-3 3s1.34 3 3 3 3-1.34 3-3-1.34-3-3-3z"
              />
            </svg>
            <svg v-else class="h-5 w-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path
                stroke-linecap="round"
                stroke-linejoin="round"
                stroke-width="2"
                d="M15 12a3 3 0 11-6 0 3 3 0 016 0z"
              />
              <path
                stroke-linecap="round"
                stroke-linejoin="round"
                stroke-width="2"
                d="M2.458 12C3.732 7.943 7.523 5 12 5c4.478 0 8.268 2.943 9.542 7-1.274 4.057-5.064 7-9.542 7-4.477 0-8.268-2.943-9.542-7z"
              />
            </svg>
            <span class="text-sm font-medium">{{ watched ? '已觀看' : '標記觀看' }}</span>
          </button>
        </div>

        <p class="break-all font-mono text-xs text-text-muted">{{ video.relative_path }}</p>
      </section>

      <section class="x-detail-info x-detail-card flex min-w-0 flex-col gap-4">
        <div class="flex flex-wrap gap-2">
          <span
            class="inline-flex rounded-md px-3.5 py-1.5 text-sm font-semibold"
            :class="
              video.file_exists
                ? 'bg-accent-primary/15 text-accent-primary'
                : 'bg-accent-secondary/15 text-accent-secondary'
            "
          >
            {{ video.file_exists ? '檔案在庫' : '缺檔' }}
          </span>
          <span
            v-if="orientationLabel"
            class="inline-flex rounded-md bg-white/5 px-3.5 py-1.5 text-sm font-semibold text-text-secondary"
          >
            {{ orientationLabel }}
          </span>
          <span
            v-if="video.watch_count"
            class="inline-flex rounded-md bg-white/5 px-3.5 py-1.5 text-sm text-text-secondary"
          >
            觀看 {{ video.watch_count }} 次
          </span>
        </div>

        <div v-if="durationLabel || fileSizeLabel" class="grid grid-cols-2 gap-4">
          <div v-if="durationLabel" class="flex flex-col gap-1">
            <span class="text-xs uppercase tracking-wider text-text-muted">時長</span>
            <span class="text-base text-text-primary">{{ durationLabel }}</span>
          </div>
          <div v-if="fileSizeLabel" class="flex flex-col gap-1">
            <span class="text-xs uppercase tracking-wider text-text-muted">檔案大小</span>
            <span class="text-base text-text-primary">{{ fileSizeLabel }}</span>
          </div>
        </div>

        <div class="flex items-center justify-between gap-3">
          <h1 class="text-base font-semibold text-text-primary">影片資訊</h1>
          <button
            type="button"
            class="x-detail-button"
            :aria-expanded="editing"
            @click="editing = !editing"
          >
            {{ editing ? '完成編輯' : '編輯資訊' }}
          </button>
        </div>
        <div v-if="!editing" class="flex flex-col gap-4">
          <div>
            <h2 class="text-xs text-text-muted">創作者</h2>
            <p class="mt-2 whitespace-pre-wrap break-words text-text-primary">
              {{ creatorText || '未設定創作者' }}
            </p>
          </div>
          <div>
            <h2 class="text-xs text-text-muted">內文</h2>
            <p class="mt-2 whitespace-pre-wrap break-words text-text-primary">
              {{ title || '暫無內文' }}
            </p>
          </div>
          <div>
            <h2 class="text-xs text-text-muted">標籤</h2>
            <p class="mt-2 whitespace-pre-wrap break-words text-accent-primary">
              {{ tagText || '未設定標籤' }}
            </p>
          </div>
        </div>
        <div v-else class="flex flex-col gap-4">
          <label class="flex flex-col gap-2">
            <span class="text-xs uppercase tracking-wider text-text-muted">內文</span>
            <textarea
              v-model="title"
              rows="3"
              maxlength="8000"
              placeholder="抓下來的推文內文會自動顯示在這裡，手動修改後再掃描會保留"
              :class="fieldClass"
            />
          </label>
          <label class="flex flex-col gap-2">
            <span class="text-xs uppercase tracking-wider text-text-muted">創作者</span>
            <input
              v-model="creatorText"
              type="text"
              placeholder="多位以頓號分隔"
              :class="fieldClass"
            />
          </label>
          <label class="flex flex-col gap-2">
            <span class="text-xs uppercase tracking-wider text-text-muted">標籤</span>
            <input v-model="tagText" type="text" placeholder="多個以頓號分隔" :class="fieldClass" />
          </label>
        </div>
        <p v-if="editing" class="text-xs text-text-muted">
          編輯完成後，請按下方「儲存」套用所有變更。
        </p>
      </section>
      <section
        class="x-detail-notes x-detail-card flex min-w-0 flex-col gap-4"
        aria-label="評價與備註"
      >
        <div class="flex flex-col gap-2">
          <span class="text-xs uppercase tracking-wider text-text-muted">評價</span>
          <StarRatingInput v-model="rating" />
        </div>

        <label class="flex flex-col gap-2">
          <span class="text-xs uppercase tracking-wider text-text-muted">備註</span>
          <textarea v-model="note" rows="5" :class="fieldClass" />
        </label>

        <div class="flex flex-wrap gap-3">
          <button
            type="button"
            class="btn-primary-surface inline-flex min-h-12 min-w-[10.5rem] flex-1 items-center justify-center rounded-[10px] px-8 text-[0.95rem] text-white shadow-sm transition-colors duration-200 disabled:opacity-60"
            :disabled="saving"
            @click="save"
          >
            {{ saving ? '儲存中' : '儲存' }}
          </button>
        </div>
      </section>
      <details class="x-detail-management x-detail-card min-w-0">
        <summary class="min-h-12 cursor-pointer py-3 font-medium text-text-secondary">
          影片與封面管理
        </summary>
        <div class="flex flex-col gap-4 pt-4">
          <div class="flex flex-wrap items-end gap-4">
            <div
              class="overflow-hidden rounded-xl bg-bg-secondary shadow-md"
              :class="coverIsPortrait ? 'aspect-[3/4] w-28' : 'aspect-video w-44'"
            >
              <img
                v-if="coverUrl"
                :src="coverUrl"
                alt=""
                class="h-full w-full object-cover"
                :ref="captureCover"
                @load="onCoverLoad"
              />
              <div
                v-else
                class="flex h-full items-center justify-center px-2 text-center text-sm text-text-muted"
              >
                無封面
              </div>
            </div>
            <div class="flex flex-col gap-2">
              <button
                type="button"
                class="inline-flex min-h-12 min-w-[10.5rem] items-center justify-center rounded-[10px] border border-[var(--border-color)] bg-[var(--bg-secondary)] px-8 text-[0.95rem] text-text-primary shadow-sm transition-colors duration-200 hover:bg-[var(--bg-white-8)]"
                @click="coverInput?.click()"
              >
                上傳封面
              </button>
              <button
                v-if="video.has_cover"
                type="button"
                class="inline-flex min-h-12 min-w-[10.5rem] items-center justify-center rounded-[10px] border border-[var(--border-color)] bg-[var(--bg-secondary)] px-8 text-[0.95rem] text-text-primary shadow-sm transition-colors duration-200 hover:bg-[var(--bg-white-8)]"
                @click="removeCover"
              >
                移除封面
              </button>
              <input
                ref="coverInput"
                type="file"
                accept="image/*"
                class="hidden"
                @change="onCoverSelected"
              />
            </div>
          </div>

          <button
            type="button"
            class="inline-flex min-h-12 min-w-[10.5rem] flex-1 items-center justify-center rounded-[10px] bg-[var(--accent-danger)] px-8 text-[0.95rem] text-white shadow-sm transition-colors duration-200 hover:brightness-110"
            @click="showDelete = true"
          >
            全部刪除
          </button>
        </div>
      </details>
    </div>

    <ConfirmDialog
      :show="showDelete"
      title="全部刪除"
      message="將永久刪除影片檔、資料庫紀錄與上傳的封面，無法復原。"
      confirm-text="移除"
      type="danger"
      @confirm="confirmDelete"
      @cancel="showDelete = false"
    />
  </div>
  <LoadingSpinner v-else size="large" text="載入詳情中..." />
</template>

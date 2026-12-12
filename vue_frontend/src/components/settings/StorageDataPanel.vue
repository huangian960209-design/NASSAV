<script setup>
import { computed, onMounted, ref, watch } from 'vue'
import { RouterLink, useRoute } from 'vue-router'
import { storageApi } from '../../api'
import { useToastStore } from '../../stores/toast'
import ResourcePagination from '../ResourcePagination.vue'
import CustomSelect from '../CustomSelect.vue'

const toastStore = useToastStore()
const route = useRoute()

const loading = ref(true)
const overview = ref(null)
const videos = ref({ items: [], total: 0, page: 1, page_size: 50, pages: 1 })
const page = ref(1)
const pageSize = ref(50)
const sort = ref('size_desc')

const pathsLoading = ref(true)
const savingPaths = ref(false)
const savingXvideoDir = ref(false)
const videoDirInput = ref('')
const xvideoDirInput = ref('')
const pathsMeta = ref(null)
const restartHint = ref(false)
const xvideoSavedHint = ref(false)

const sortOptions = [
  { value: 'size_desc', label: '依容量（大→小）' },
  { value: 'name_asc', label: '依番號（A→Z）' },
]

const summaryCards = computed(() => {
  if (!overview.value) return []
  return [
    {
      label: '影片總容量',
      value: `${overview.value.video_total_gb} GB`,
      hint: `${overview.value.video_file_count} 個檔案`,
    },
    {
      label: 'X 影片總容量',
      value: `${overview.value.xvideo_total_gb ?? 0} GB`,
      hint: `${overview.value.xvideo_file_count ?? 0} 個檔案`,
    },
    {
      label: '影片下載目錄',
      value: overview.value.video_dir || '—',
      hint: '新下載的 .mp4 會存入此目錄',
      mono: true,
    },
    {
      label: '封面與其他資源',
      value: `${overview.value.other_total_gb ?? overview.value.total_gb} GB`,
      hint: overview.value.resource_root,
      mono: true,
    },
  ]
})

async function loadPaths() {
  pathsLoading.value = true
  try {
    const resp = await storageApi.getPaths()
    pathsMeta.value = resp.data ?? null
    if (pathsMeta.value?.video_dir) {
      videoDirInput.value = pathsMeta.value.video_dir
    }
    if (pathsMeta.value?.xvideo_dir) {
      xvideoDirInput.value = pathsMeta.value.xvideo_dir
    }
  } catch (err) {
    toastStore.error(err.message || '載入影片目錄設定失敗')
  } finally {
    pathsLoading.value = false
  }
}

async function saveXvideoDir() {
  const trimmed = xvideoDirInput.value.trim()
  if (!trimmed) {
    toastStore.error('請輸入 X 影片掃描目錄的絕對路徑')
    return
  }
  savingXvideoDir.value = true
  xvideoSavedHint.value = false
  try {
    const resp = await storageApi.updatePaths({ xvideo_dir: trimmed })
    const saved = resp.data?.xvideo_dir ?? trimmed
    xvideoDirInput.value = saved
    xvideoSavedHint.value = true
    toastStore.success(resp.message || 'X 影片掃描目錄已更新')
    await Promise.all([loadPaths(), loadStats()])
  } catch (err) {
    toastStore.error(err.message || '更新 X 影片掃描目錄失敗')
  } finally {
    savingXvideoDir.value = false
  }
}

async function saveVideoDir() {
  const trimmed = videoDirInput.value.trim()
  if (!trimmed) {
    toastStore.error('請輸入影片下載目錄的絕對路徑')
    return
  }
  savingPaths.value = true
  restartHint.value = false
  try {
    const resp = await storageApi.updatePaths({ video_dir: trimmed })
    const saved = resp.data?.video_dir ?? trimmed
    videoDirInput.value = saved
    restartHint.value = Boolean(resp.data?.requires_restart)
    toastStore.success(resp.message || '影片目錄已更新')
    await Promise.all([loadPaths(), loadStats()])
  } catch (err) {
    toastStore.error(err.message || '更新影片目錄失敗')
  } finally {
    savingPaths.value = false
  }
}

async function loadStats() {
  loading.value = true
  try {
    const resp = await storageApi.getStats({
      page: page.value,
      page_size: pageSize.value,
      sort: sort.value,
    })
    overview.value = resp.data?.overview ?? null
    videos.value = resp.data?.videos ?? videos.value
    page.value = videos.value.page ?? page.value
  } catch (err) {
    toastStore.error(err.message || '載入儲存資料失敗')
  } finally {
    loading.value = false
  }
}

function onPageChange(nextPage) {
  page.value = nextPage
  loadStats()
}

function onPageSizeChange(nextSize) {
  pageSize.value = Math.max(1, Number(nextSize) || pageSize.value)
  page.value = 1
  loadStats()
}

watch(sort, () => {
  page.value = 1
  loadStats()
})

onMounted(() => {
  loadPaths()
  loadStats()
})
</script>

<template>
  <div>
    <div class="mb-6">
      <h2 class="text-xl font-semibold text-[var(--text-primary)] mb-2">儲存資料</h2>
      <p class="text-sm text-[var(--text-muted)]">
        設定影片下載位置。X 影片的資料夾沿用 Nyxia : X 下載器，這裡只指定和「本機下載資料夾」相同的影片路徑。
      </p>
    </div>

    <div
      class="mb-8 rounded-xl border border-white/10 bg-[var(--bg-black-40)] p-4 sm:p-5"
    >
      <h3 class="text-base font-semibold text-[var(--text-primary)] mb-1">影片下載目錄</h3>
      <p class="text-sm text-[var(--text-muted)] mb-4">
        請填寫本機絕對路徑（例如 <code class="text-[var(--text-secondary)]">E:/Nyxia/video</code>）。
        儲存後會寫入環境設定；請重啟 API 與下載 worker 後新路徑才會完全生效。
      </p>

      <div v-if="pathsLoading" class="text-sm text-[var(--text-muted)]">載入目錄設定…</div>
      <div v-else class="flex flex-col sm:flex-row gap-3 sm:items-stretch">
        <input
          v-model="videoDirInput"
          type="text"
          autocomplete="off"
          spellcheck="false"
          placeholder="E:/Nyxia/video"
          class="flex-1 min-w-0 rounded-lg border border-white/10 bg-[var(--bg-secondary)] px-3 py-2 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:ring-2 focus:ring-[var(--accent-primary)]/40 transition-colors"
        />
        <button
          type="button"
          class="shrink-0 rounded-lg px-4 py-2 text-sm font-medium text-white bg-[var(--accent-primary)] hover:opacity-90 transition-opacity duration-200 disabled:opacity-50"
          :disabled="savingPaths"
          @click="saveVideoDir"
        >
          {{ savingPaths ? '儲存中…' : '儲存目錄' }}
        </button>
      </div>

      <p
        v-if="restartHint"
        class="mt-3 text-sm text-[var(--accent-tertiary)]"
      >
        設定已寫入 .env。請執行
        <code class="text-[var(--text-secondary)]">.\scripts\dev-local.ps1 -Stop</code>
        後再重新啟動，或重啟 Docker Compose 中的 api / download-worker。
      </p>
    </div>

    <div
      class="mb-8 rounded-xl border border-white/10 bg-[var(--bg-black-40)] p-4 sm:p-5"
    >
      <h3 class="text-base font-semibold text-[var(--text-primary)] mb-1">X 影片資料夾</h3>
      <p class="text-sm text-[var(--text-muted)] mb-4">
        填寫和擴充功能「本機下載資料夾」相同的路徑（例如
        <code class="text-[var(--text-secondary)]">E:/Nyxia/x</code>）。
        縮圖與推文 HTML 用擴充功能的「影片縮圖儲存資料夾」，不必在這裡再設一次。
        下載完成後會自動掃描入庫。
      </p>

      <div v-if="pathsLoading" class="text-sm text-[var(--text-muted)]">載入目錄設定…</div>
      <div v-else class="flex flex-col sm:flex-row gap-3 sm:items-stretch">
        <input
          v-model="xvideoDirInput"
          type="text"
          autocomplete="off"
          spellcheck="false"
          placeholder="E:/Nyxia/xvideo"
          class="flex-1 min-w-0 rounded-lg border border-white/10 bg-[var(--bg-secondary)] px-3 py-2 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:ring-2 focus:ring-[var(--accent-primary)]/40 transition-colors"
        />
        <button
          type="button"
          class="shrink-0 rounded-lg px-4 py-2 text-sm font-medium text-white bg-[var(--accent-primary)] hover:opacity-90 transition-opacity duration-200 disabled:opacity-50"
          :disabled="savingXvideoDir"
          @click="saveXvideoDir"
        >
          {{ savingXvideoDir ? '儲存中…' : '儲存目錄' }}
        </button>
      </div>

      <p v-if="xvideoSavedHint" class="mt-3 text-sm text-[var(--accent-tertiary)]">
        掃描目錄已更新。下次掃描會改看這個位置。
      </p>
    </div>

    <div v-if="loading && !overview" class="text-center py-12">
      <div
        class="inline-block animate-spin rounded-full h-8 w-8"
        style="border-bottom: 2px solid var(--accent-primary)"
      />
      <p class="mt-3 text-[var(--text-muted)]">載入中...</p>
    </div>

    <template v-else-if="overview">
      <div class="grid gap-4 xl:grid-cols-4 sm:grid-cols-2 mb-8">
        <div
          v-for="card in summaryCards"
          :key="card.label"
          class="rounded-xl border border-white/10 bg-[var(--bg-black-40)] p-4"
        >
          <p class="text-sm text-[var(--text-muted)] mb-1">{{ card.label }}</p>
          <p
            class="text-2xl font-bold text-[var(--text-primary)] break-all"
            :class="card.mono ? 'text-base sm:text-lg font-semibold font-mono' : ''"
          >
            {{ card.value }}
          </p>
          <p class="text-xs text-[var(--text-muted)] mt-2 break-all">{{ card.hint }}</p>
        </div>
      </div>

      <div class="mb-8 overflow-x-auto">
        <h3 class="text-base font-semibold text-[var(--text-primary)] mb-3">目錄用量</h3>
        <table class="w-full">
          <thead>
            <tr style="border-bottom: 1px solid var(--border-color)">
              <th class="text-left py-3 px-4 text-sm font-semibold text-[var(--text-muted)]">
                類型
              </th>
              <th class="text-left py-3 px-4 text-sm font-semibold text-[var(--text-muted)]">
                路徑
              </th>
              <th class="text-left py-3 px-4 text-sm font-semibold text-[var(--text-muted)]">
                檔案數
              </th>
              <th class="text-left py-3 px-4 text-sm font-semibold text-[var(--text-muted)]">
                占用
              </th>
            </tr>
          </thead>
          <tbody>
            <tr
              v-for="row in overview.categories"
              :key="row.id"
              class="hover:bg-white/[0.02] transition-colors"
              style="border-bottom: 1px solid rgba(255, 255, 255, 0.04)"
            >
              <td class="py-4 px-4 text-[var(--text-primary)] font-medium">{{ row.label }}</td>
              <td class="py-4 px-4 text-xs font-mono text-[var(--text-muted)] break-all">
                {{ row.path }}
              </td>
              <td class="py-4 px-4 text-sm text-[var(--text-secondary)]">{{ row.file_count }}</td>
              <td class="py-4 px-4 text-sm text-[var(--text-primary)]">{{ row.size_gb }} GB</td>
            </tr>
          </tbody>
        </table>
      </div>

      <div class="flex flex-wrap items-center justify-between gap-3 mb-4">
        <h3 class="text-base font-semibold text-[var(--text-primary)]">影片檔案</h3>
        <div class="w-full sm:w-56">
          <CustomSelect
            :model-value="sort"
            :options="sortOptions"
            placeholder="排序方式"
            full-width
            @update:model-value="sort = $event"
          />
        </div>
      </div>

      <div v-if="videos.items.length === 0" class="text-center py-8 text-[var(--text-muted)]">
        目前沒有 .mp4 影片檔
      </div>
      <div v-else class="overflow-x-auto">
        <table class="w-full">
          <thead>
            <tr style="border-bottom: 1px solid var(--border-color)">
              <th class="text-left py-3 px-4 text-sm font-semibold text-[var(--text-muted)]">
                番號
              </th>
              <th class="text-left py-3 px-4 text-sm font-semibold text-[var(--text-muted)]">
                路徑
              </th>
              <th class="text-left py-3 px-4 text-sm font-semibold text-[var(--text-muted)]">
                大小
              </th>
            </tr>
          </thead>
          <tbody>
            <tr
              v-for="item in videos.items"
              :key="item.avid"
              class="hover:bg-white/[0.02] transition-colors"
              style="border-bottom: 1px solid rgba(255, 255, 255, 0.04)"
            >
              <td class="py-4 px-4">
                <RouterLink
                  :to="{
                    path: `/resource/${item.avid}`,
                    query: { from: route.fullPath },
                  }"
                  class="font-medium text-[var(--accent-primary)] no-underline hover:underline transition-colors duration-200"
                  :title="`開啟 ${item.avid}`"
                >
                  {{ item.avid }}
                </RouterLink>
              </td>
              <td class="py-4 px-4 text-xs font-mono text-[var(--text-muted)] break-all">
                {{ item.path }}
              </td>
              <td class="py-4 px-4 text-sm text-[var(--text-secondary)] whitespace-nowrap">
                {{ item.size_gb }} GB
              </td>
            </tr>
          </tbody>
        </table>

        <ResourcePagination
          v-if="videos.pages > 1"
          :page="videos.page"
          :pages="videos.pages"
          :page-size="videos.page_size"
          :total="videos.total"
          @change-page="onPageChange"
          @change-page-size="onPageSizeChange"
        />
      </div>

      <div
        class="mt-8 rounded-xl border border-white/10 bg-[var(--bg-black-40)] p-4 text-sm text-[var(--text-muted)]"
      >
        <p class="font-semibold text-[var(--text-secondary)] mb-2">關於路徑顯示：</p>
        <ul class="list-disc list-inside space-y-1">
          <li>
            影片可存放在獨立磁碟；封面、縮圖等仍位於資源目錄
            <code class="text-[var(--text-secondary)]">resource/</code> 下。
          </li>
          <li>
            列表中的影片路徑會優先顯示
            <code class="text-[var(--text-secondary)]">VIDEO_HOST_DIR</code>
            （與下載目錄相同），方便複製到本機播放器。
          </li>
          <li>Docker 部署時請同步設定根目錄 <code class="text-[var(--text-secondary)]">.env</code> 的
            <code class="text-[var(--text-secondary)]">NYXIA_VIDEO_DIR</code>（或舊版 <code class="text-[var(--text-secondary)]">NASSAV_VIDEO_DIR</code>）掛載。
          </li>
          <li>容量以實際磁碟上的檔案為準，與資料庫紀錄可能略有差異。</li>
        </ul>
      </div>
    </template>
  </div>
</template>

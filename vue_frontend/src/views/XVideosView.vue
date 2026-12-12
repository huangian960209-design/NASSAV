<script setup>
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import CustomSelect from '../components/CustomSelect.vue'
import ResourcePagination from '../components/ResourcePagination.vue'
import XVideoCard from '../components/XVideoCard.vue'
import { xVideoApi } from '../api'
import { useToastStore } from '../stores/toast'

const props = defineProps({
  creatorId: {
    type: String,
    default: '',
  },
  tagId: {
    type: String,
    default: '',
  },
})

const route = useRoute()
const router = useRouter()
const toastStore = useToastStore()

const videos = ref([])
const pagination = ref({ total: 0, page: 1, page_size: 24, pages: 0, directory: '' })
const loading = ref(false)
const loadError = ref('')
const scanning = ref(false)
const searchQuery = ref(String(route.query.search || ''))
const favorite = ref(String(route.query.favorite || ''))
const creatorFilter = ref(String(route.query.creator || ''))
const tagFilter = ref(String(route.query.tag || ''))
const page = ref(Number(route.query.page) || 1)
const pageSize = ref(Number(route.query.pageSize) || 24)
const creators = ref([])
const tags = ref([])
const scopeName = ref('')

const favoriteOptions = [
  { value: '', label: '全部影片' },
  { value: '1', label: '只看喜歡' },
]
const creatorOptions = computed(() => [
  { value: '', label: '全部創作者' },
  ...creators.value.map((item) => ({ value: String(item.id), label: item.name })),
])
const tagOptions = computed(() => [
  { value: '', label: '全部標籤' },
  ...tags.value.map((item) => ({ value: String(item.id), label: item.name })),
])

const heading = computed(() => {
  if (props.creatorId) return scopeName.value || '創作者'
  if (props.tagId) return scopeName.value || '標籤'
  return 'X 影片'
})

const description = computed(() => {
  const total = pagination.value.total || 0
  const directory = pagination.value.directory
  if (props.creatorId || props.tagId) return total ? `共 ${total} 部` : '這個分類還沒有影片'
  if (directory) return `共 ${total} 部。用 NASSAV : X 下載器下載後會自動入庫。`
  return `共 ${total} 部`
})

let searchTimer = null

function currentQuery() {
  const query = {
    page: page.value,
    page_size: pageSize.value,
  }
  if (searchQuery.value.trim()) query.q = searchQuery.value.trim()
  if (favorite.value) query.favorite = favorite.value
  if (props.creatorId) query.creator = props.creatorId
  else if (creatorFilter.value) query.creator = creatorFilter.value
  if (props.tagId) query.tag = props.tagId
  else if (tagFilter.value) query.tag = tagFilter.value
  return query
}

async function loadFilters() {
  try {
    const [creatorResult, tagResult] = await Promise.all([
      xVideoApi.creators({ page: 1, page_size: 100 }),
      xVideoApi.tags({ page: 1, page_size: 100 }),
    ])
    creators.value = creatorResult.data || []
    tags.value = tagResult.data || []
  } catch {
    creators.value = []
    tags.value = []
  }
}

async function loadScope() {
  scopeName.value = ''
  try {
    if (props.creatorId) {
      const result = await xVideoApi.creator(props.creatorId)
      scopeName.value = result.data?.name || ''
    } else if (props.tagId) {
      const result = await xVideoApi.tag(props.tagId)
      scopeName.value = result.data?.name || ''
    }
  } catch {
    scopeName.value = ''
  }
}

async function loadVideos() {
  loading.value = true
  loadError.value = ''
  try {
    const result = await xVideoApi.list(currentQuery())
    videos.value = result.data || []
    pagination.value = {
      total: 0,
      page: page.value,
      page_size: pageSize.value,
      pages: 0,
      directory: '',
      ...(result.pagination || {}),
    }
  } catch (error) {
    loadError.value = error.message || '無法載入 X 影片'
    toastStore.error(loadError.value)
  } finally {
    loading.value = false
  }
}

function syncRoute() {
  const query = {}
  if (searchQuery.value.trim()) query.search = searchQuery.value.trim()
  if (favorite.value) query.favorite = favorite.value
  if (!props.creatorId && creatorFilter.value) query.creator = creatorFilter.value
  if (!props.tagId && tagFilter.value) query.tag = tagFilter.value
  if (page.value > 1) query.page = String(page.value)
  if (pageSize.value !== 24) query.pageSize = String(pageSize.value)
  router.replace({ query })
}

async function reload() {
  syncRoute()
  await loadVideos()
}

function onSearchInput() {
  clearTimeout(searchTimer)
  searchTimer = setTimeout(() => {
    page.value = 1
    reload()
  }, 300)
}

onBeforeUnmount(() => {
  clearTimeout(searchTimer)
})

function onFilterChange() {
  page.value = 1
  reload()
}

function loadPage(nextPage) {
  page.value = nextPage
  reload()
}

function onPageSizeChange(nextSize) {
  pageSize.value = nextSize
  page.value = 1
  reload()
}

async function scan() {
  if (scanning.value) return
  scanning.value = true
  try {
    const result = await xVideoApi.scan()
    const summary = result.data || {}
    toastStore.success(
      `掃描完成：新增 ${summary.created || 0}、更新 ${summary.updated || 0}、缺檔 ${summary.missing || 0}`
    )
    await Promise.all([loadFilters(), loadVideos()])
  } catch (error) {
    toastStore.error(error.message || '掃描失敗')
  } finally {
    scanning.value = false
  }
}

watch(
  () => [props.creatorId, props.tagId],
  async () => {
    page.value = 1
    await loadScope()
    await reload()
  }
)

onMounted(async () => {
  await Promise.all([loadFilters(), loadScope(), loadVideos()])
})
</script>

<template>
  <div>
    <div class="mb-6 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
      <div>
        <h1 class="text-[2rem] font-bold text-text-primary">{{ heading }}</h1>
        <p class="mt-2 text-sm text-text-muted">{{ description }}</p>
      </div>
      <button
        v-if="!creatorId && !tagId"
        type="button"
        class="rounded-lg bg-accent-primary px-4 py-2 text-sm font-medium text-bg-primary transition-colors duration-200 hover:bg-opacity-80 disabled:opacity-60"
        :disabled="scanning"
        @click="scan"
      >
        {{ scanning ? '掃描中' : '掃描入庫' }}
      </button>
    </div>

    <div class="mb-6 flex flex-col gap-3 sm:flex-row sm:flex-wrap">
      <input
        v-model="searchQuery"
        type="search"
        placeholder="搜尋標題或路徑"
        class="w-full rounded-lg border border-white/10 bg-bg-secondary px-4 py-3 text-text-primary sm:max-w-xs"
        @input="onSearchInput"
      />
      <CustomSelect v-model="favorite" :options="favoriteOptions" @update:model-value="onFilterChange" />
      <CustomSelect
        v-if="!creatorId"
        v-model="creatorFilter"
        :options="creatorOptions"
        @update:model-value="onFilterChange"
      />
      <CustomSelect
        v-if="!tagId"
        v-model="tagFilter"
        :options="tagOptions"
        @update:model-value="onFilterChange"
      />
    </div>

    <p v-if="loading" class="text-sm text-text-muted">載入中</p>
    <p v-else-if="loadError" class="rounded-lg border border-white/10 bg-bg-secondary p-4 text-text-secondary">
      {{ loadError }}
    </p>
    <p v-else-if="!videos.length" class="rounded-lg border border-white/10 bg-bg-secondary p-4 text-text-secondary">
      還沒有符合條件的影片。
    </p>
    <div v-else class="grid grid-cols-1 items-start gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
      <XVideoCard v-for="video in videos" :key="video.id" :video="video" />
    </div>

    <ResourcePagination
      v-if="pagination.pages > 1"
      :page="pagination.page || page"
      :pages="pagination.pages"
      :page-size="pagination.page_size || pageSize"
      :total="pagination.total || 0"
      @change-page="loadPage"
      @change-page-size="onPageSizeChange"
    />
  </div>
</template>

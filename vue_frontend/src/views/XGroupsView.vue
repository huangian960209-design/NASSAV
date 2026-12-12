<script setup>
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import ResourcePagination from '../components/ResourcePagination.vue'
import { xVideoApi } from '../api'
import { useToastStore } from '../stores/toast'

const props = defineProps({
  kind: {
    type: String,
    required: true,
  },
})

const router = useRouter()
const toastStore = useToastStore()
const items = ref([])
const pagination = ref({ total: 0, page: 1, pages: 0, page_size: 24 })
const searchQuery = ref('')
const page = ref(1)
const loading = ref(false)
const loadError = ref('')

const isCreators = computed(() => props.kind === 'creators')
const heading = computed(() => (isCreators.value ? '創作者' : '標籤'))

let searchTimer = null

async function load() {
  loading.value = true
  loadError.value = ''
  try {
    const params = { page: page.value, page_size: 24 }
    if (searchQuery.value.trim()) params.q = searchQuery.value.trim()
    const result = isCreators.value ? await xVideoApi.creators(params) : await xVideoApi.tags(params)
    items.value = result.data || []
    pagination.value = result.pagination || pagination.value
  } catch (error) {
    loadError.value = error.message || '無法載入清單'
    toastStore.error(loadError.value)
  } finally {
    loading.value = false
  }
}

function onSearchInput() {
  clearTimeout(searchTimer)
  searchTimer = setTimeout(() => {
    page.value = 1
    load()
  }, 300)
}

onBeforeUnmount(() => {
  clearTimeout(searchTimer)
})

function openItem(item) {
  if (isCreators.value) {
    router.push({ name: 'XCreatorVideos', params: { creatorId: String(item.id) } })
    return
  }
  router.push({ name: 'XTagVideos', params: { tagId: String(item.id) } })
}

function loadPage(nextPage) {
  page.value = nextPage
  load()
}

watch(
  () => props.kind,
  () => {
    page.value = 1
    searchQuery.value = ''
    load()
  }
)

onMounted(load)
</script>

<template>
  <div>
    <div class="mb-6">
      <h1 class="text-[2rem] font-bold text-text-primary">{{ heading }}</h1>
      <p class="mt-2 text-sm text-text-muted">
        {{ pagination.total ? `共 ${pagination.total} 個` : '掃描入庫後會出現在這裡' }}
      </p>
    </div>

    <input
      v-model="searchQuery"
      type="search"
      :placeholder="isCreators ? '搜尋創作者' : '搜尋標籤'"
      class="mb-6 w-full rounded-lg border border-white/10 bg-bg-secondary px-4 py-3 text-text-primary sm:max-w-xs"
      @input="onSearchInput"
    />

    <p v-if="loading" class="text-sm text-text-muted">載入中</p>
    <p v-else-if="loadError" class="rounded-lg border border-white/10 bg-bg-secondary p-4 text-text-secondary">
      {{ loadError }}
    </p>
    <p v-else-if="!items.length" class="rounded-lg border border-white/10 bg-bg-secondary p-4 text-text-secondary">
      還沒有資料。
    </p>
    <div v-else class="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
      <button
        v-for="item in items"
        :key="item.id"
        type="button"
        class="flex items-center justify-between rounded-lg border border-white/10 bg-bg-secondary p-4 text-left transition-colors duration-200 hover:bg-opacity-80"
        @click="openItem(item)"
      >
        <span class="truncate text-base font-medium text-text-primary">{{ item.name }}</span>
        <span class="ml-3 shrink-0 text-sm text-text-muted">{{ item.video_count }} 部</span>
      </button>
    </div>

    <ResourcePagination
      v-if="pagination.pages > 1"
      :page="pagination.page || page"
      :pages="pagination.pages"
      :page-size="pagination.page_size || 24"
      :total="pagination.total || 0"
      @change-page="loadPage"
    />
  </div>
</template>

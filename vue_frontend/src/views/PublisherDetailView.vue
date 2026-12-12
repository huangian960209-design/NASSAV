<script setup>
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { downloadApi, publisherApi, resourceApi } from '../api'
import { useResourceStore } from '../stores/resource'
import { useToastStore } from '../stores/toast'
import ResourceCard from '../components/ResourceCard.vue'
import ResourcePagination from '../components/ResourcePagination.vue'
import LoadingSpinner from '../components/LoadingSpinner.vue'
import EmptyState from '../components/EmptyState.vue'
import ResourceSearchBar from '../components/ResourceSearchBar.vue'
import RandomPickButton from '../components/RandomPickButton.vue'

const route = useRoute()
const router = useRouter()
const resourceStore = useResourceStore()
const toastStore = useToastStore()

const publisherId = ref(route.params.publisherId || '')
const page = ref(parseInt(route.query.page) || 1)
const pageSize = ref(parseInt(route.query.pageSize) || 18)
const sortBy = ref(route.query.sortBy || 'metadata_create_time')
const sortOrder = ref(route.query.order || 'desc')
const searchQuery = ref(route.query.search || '')
const filterStatus = ref(route.query.status || 'all')

const publisher = ref({ id: publisherId.value, name: '', resource_count: 0 })
const loadingPublisher = ref(false)

const randomPickFilterState = computed(() => ({
  searchQuery: searchQuery.value,
  filterStatus: filterStatus.value,
  publisher: publisherId.value || undefined,
}))

async function loadPublisherInfo(id) {
  loadingPublisher.value = true
  try {
    const response = await publisherApi.getList({ id: String(id), page: 1, page_size: 1 })
    if (
      response &&
      response.code === 200 &&
      Array.isArray(response.data) &&
      response.data.length > 0
    ) {
      publisher.value = response.data[0]
    } else {
      publisher.value = { id, name: String(id), resource_count: 0 }
    }
  } catch {
    publisher.value = { id, name: String(id), resource_count: 0 }
  } finally {
    loadingPublisher.value = false
  }
}

async function fetchResources(p = 1) {
  const pg = Number(p || 1)
  page.value = pg
  const params = {
    page: pg,
    page_size: pageSize.value,
    publisher: publisherId.value,
    search: searchQuery.value,
    sort_by: sortBy.value,
    order: sortOrder.value,
  }
  if (filterStatus.value === 'watched') params.watched = true
  else if (filterStatus.value === 'unwatched') params.watched = false
  else if (filterStatus.value === 'favorite') params.is_favorite = true
  else if (filterStatus.value === 'rated') params.has_rating = true
  else if (filterStatus.value === 'unrated') params.has_rating = false
  else if (filterStatus.value !== 'all') params.status = filterStatus.value

  await resourceStore.fetchResources(params)
}

function onSortChange() {
  page.value = 1
  fetchResources(1)
}

const displayedResources = computed(() => {
  const raw =
    resourceStore.resources && resourceStore.resources.value !== undefined
      ? resourceStore.resources.value
      : resourceStore.resources
  if (Array.isArray(raw)) return raw
  if (raw && Array.isArray(raw.results)) return raw.results
  if (raw && Array.isArray(raw.data)) return raw.data
  return []
})

const iconText = computed(() => {
  if (!publisher.value?.name) return '發'
  return publisher.value.name.trim().slice(0, 2)
})

const displayedCount = computed(() => {
  if (publisher.value?.resource_count != null) return publisher.value.resource_count
  return resourceStore.pagination?.total || 0
})

function goBack() {
  const fromPath = route.query.from
  if (fromPath) router.push(fromPath)
  else router.back()
}

async function handleDownload(avid) {
  try {
    await resourceStore.submitDownload(avid)
    toastStore.success(`${avid} 下載任務已提交`)
  } catch (err) {
    toastStore.error(err.message || '下載失敗')
  }
}

async function handleRefresh(avid) {
  try {
    await resourceStore.refreshResource(avid)
  } catch (err) {
    toastStore.error(err.message || '重新整理失敗')
  }
}

async function handleDeleteResource(avid) {
  try {
    await resourceApi.delete(avid)
    await fetchResources(page.value)
    await loadPublisherInfo(publisherId.value)
    toastStore.success(`${avid} 已被完全刪除`)
  } catch (err) {
    toastStore.error(err.message || '刪除失敗')
  }
}

async function handleDeleteFile(avid) {
  try {
    await downloadApi.deleteFile(avid)
    await fetchResources(page.value)
    toastStore.success(`${avid} 已刪除影片`)
  } catch (err) {
    toastStore.error(err.message || '刪除失敗')
  }
}

function changePage(newPage) {
  page.value = Number(newPage) || 1
  fetchResources(page.value)
}

function onPageSizeChange(newSize) {
  if (newSize != null) pageSize.value = Number(newSize) || pageSize.value
  page.value = 1
  fetchResources(1)
}

let searchTimer = null
watch(searchQuery, () => {
  if (searchTimer) clearTimeout(searchTimer)
  searchTimer = setTimeout(() => {
    page.value = 1
    fetchResources(1)
  }, 300)
})

watch([page, pageSize, searchQuery, sortBy, sortOrder, filterStatus], () => {
  const query = { page: page.value }
  if (pageSize.value !== 18) query.pageSize = pageSize.value
  if (searchQuery.value) query.search = searchQuery.value
  if (sortBy.value !== 'metadata_create_time') query.sortBy = sortBy.value
  if (sortOrder.value !== 'desc') query.order = sortOrder.value
  if (filterStatus.value !== 'all') query.status = filterStatus.value
  if (route.query.from) query.from = route.query.from
  router.replace({ query })
})

watch(
  () => route.params.publisherId,
  async (value) => {
    publisherId.value = value
    page.value = 1
    await loadPublisherInfo(publisherId.value)
    await fetchResources(1)
  }
)

onMounted(async () => {
  publisherId.value = route.params.publisherId
  await loadPublisherInfo(publisherId.value)
  await fetchResources(page.value)
})

onBeforeUnmount(() => {
  if (searchTimer) clearTimeout(searchTimer)
})
</script>

<template>
  <div class="pb-6 pt-2 md:px-6">
    <button class="tw-back-btn mb-10" type="button" @click="goBack">
      <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
        <path
          stroke-linecap="round"
          stroke-linejoin="round"
          stroke-width="2"
          d="M19 12H5M12 5l-7 7 7 7"
        />
      </svg>
      返回
    </button>

    <div class="mb-6 flex items-center gap-4 sm:gap-6">
      <div
        class="flex h-16 w-16 shrink-0 items-center justify-center rounded-full border-2 text-xl font-bold sm:h-28 sm:w-28 sm:text-4xl"
        style="
          color: var(--detail-badge-text);
          background: var(--detail-badge-bg);
          border-color: var(--detail-badge-border);
          box-shadow: var(--detail-badge-shadow);
        "
      >
        {{ iconText }}
      </div>
      <div class="min-w-0 flex-1">
        <div class="break-words text-xl font-semibold text-primary sm:text-2xl">
          {{ publisher.name }}
        </div>
        <div class="text-sm text-muted">共有 {{ displayedCount }} 部作品</div>
      </div>
    </div>

    <div class="mb-6 flex flex-wrap items-start gap-4">
      <div class="min-w-0 w-full flex-1 sm:w-auto sm:min-w-[280px]">
        <ResourceSearchBar
          v-model:search-query="searchQuery"
          v-model:filter-status="filterStatus"
          v-model:sort-by="sortBy"
          v-model:sort-order="sortOrder"
          :show-favorite-filter="true"
          :show-watched-filter="true"
          :show-metadata-update-sort="true"
          class="!mb-0"
          @sort-change="onSortChange"
        />
      </div>
      <RandomPickButton
        :filter-state="randomPickFilterState"
        :disabled="resourceStore.loading || resourceStore.pagination.total === 0"
        @error="(msg) => toastStore.error(msg)"
        @picked="(item) => toastStore.success(`抽中：${item.avid}`)"
      />
    </div>

    <LoadingSpinner v-if="resourceStore.loading || loadingPublisher" size="large" text="載入資源中..." />

    <EmptyState
      v-else-if="displayedResources.length === 0"
      icon="◇"
      title="暫無資源"
      :description="searchQuery ? '沒有找到匹配的資源' : '此發行商尚無關聯作品'"
    />

    <div v-else class="resource-card-grid">
      <ResourceCard
        v-for="resource in displayedResources"
        :key="resource.avid"
        :resource="resource"
        cover-size="medium"
        @download="handleDownload"
        @refresh="handleRefresh"
        @delete="handleDeleteResource"
        @delete-file="handleDeleteFile"
      />
    </div>

    <ResourcePagination
      :page="page"
      :pages="resourceStore.pagination.pages"
      :page-size="pageSize"
      :total="resourceStore.pagination.total"
      @change-page="changePage"
      @change-page-size="onPageSizeChange"
    />
  </div>
</template>

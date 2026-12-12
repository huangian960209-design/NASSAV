<template>
  <div class="publishers-page">
    <div class="mb-8">
      <h1 class="text-[2rem] font-bold text-[var(--text-primary)] mb-2">發行商庫</h1>
      <p class="text-[var(--text-muted)] text-base">
        {{
          store.pagination.total
            ? '共有' + store.pagination.total + '個發行商'
            : '檢視所有發行商資訊'
        }}
      </p>
    </div>

    <div class="mobile-stack-selects mb-6 flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center">
      <div class="relative min-w-0 w-full flex-1 sm:w-auto">
        <svg
          class="absolute left-4 top-1/2 -translate-y-1/2 w-5 h-5"
          style="color: var(--text-muted)"
          fill="none"
          stroke="currentColor"
          viewBox="0 0 24 24"
        >
          <path
            stroke-linecap="round"
            stroke-linejoin="round"
            stroke-width="2"
            d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z"
          />
        </svg>
        <input
          v-model="searchQuery"
          type="text"
          placeholder="搜尋發行商名稱..."
          class="w-full py-3.5 px-4 pl-11 rounded-xl text-[var(--text-primary)] text-[0.95rem]"
          style="background: var(--bg-overlay); border: 1px solid var(--border-color)"
        />
      </div>

      <div class="flex w-full flex-col gap-3 sm:w-auto sm:flex-row sm:items-center">
        <CustomSelect
          v-model="sortBy"
          :options="sortByOptions"
          class="sm:min-w-[10rem]"
          @update:model-value="onSortChange"
        />
        <CustomSelect
          v-model="sortOrder"
          :options="sortOrderOptions"
          class="sm:min-w-[8rem]"
          @update:model-value="onSortChange"
        />
      </div>
    </div>

    <div class="group-card-grid cols-6">
      <PublisherGroupCard
        v-for="item in displayGroups"
        :key="item.id"
        :publisher="item"
        :pinned="isPinned(item.id)"
        @toggle-pin="togglePin(item.id)"
        @click="openPublisher(item)"
      />
    </div>

    <ResourcePagination
      v-if="store.pagination && store.pagination.pages > 0"
      :page="page"
      :pages="store.pagination.pages"
      :page-size="pageSize"
      :total="store.pagination.total || 0"
      @change-page="loadPage"
      @change-page-size="onPageSizeChange"
    />
  </div>
</template>

<script>
import PublisherGroupCard from '../components/PublisherGroupCard.vue'
import CustomSelect from '../components/CustomSelect.vue'
import ResourcePagination from '../components/ResourcePagination.vue'
import { useGroupListPins } from '../composables/useGroupListPins'
import { usePublisherGroupsStore } from '../stores/publisherGroups'
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'

export default {
  name: 'PublishersView',
  components: { PublisherGroupCard, CustomSelect, ResourcePagination },
  setup() {
    const store = usePublisherGroupsStore()
    const route = useRoute()
    const router = useRouter()
    const { togglePin, isPinned, sortGroups } = useGroupListPins('publishers')
    const displayGroups = computed(() => sortGroups(store.groups))

    const page = ref(parseInt(route.query.page) || 1)
    const pageSize = ref(parseInt(route.query.pageSize) || 18)
    const searchQuery = ref(route.query.search || '')
    const sortBy = ref(route.query.sortBy || 'count')
    const sortOrder = ref(route.query.order || 'desc')
    const sortByOptions = [
      { value: 'count', label: '按作品數' },
      { value: 'name', label: '按發行商名稱' },
    ]
    const sortOrderOptions = [
      { value: 'desc', label: '降序' },
      { value: 'asc', label: '升序' },
    ]

    async function loadPage(p = 1) {
      const ps = Number(pageSize.value || 18)
      const pg = Number(p || 1)
      page.value = pg
      await store.load({
        page: pg,
        page_size: ps,
        order_by: sortBy.value || 'count',
        order: sortOrder.value || 'desc',
        search: searchQuery.value || undefined,
      })
    }

    function openPublisher(item) {
      router.push({
        path: `/publishers/${item.id}`,
        query: { from: route.fullPath },
      })
    }

    function onSortChange() {
      page.value = 1
      loadPage(1)
    }

    function onPageSizeChange(newSize) {
      if (newSize != null) pageSize.value = Number(newSize) || pageSize.value
      page.value = 1
      loadPage(1)
    }

    let _searchTimer = null
    watch(searchQuery, () => {
      if (_searchTimer) clearTimeout(_searchTimer)
      _searchTimer = setTimeout(() => {
        page.value = 1
        loadPage(1)
      }, 300)
    })

    onBeforeUnmount(() => {
      if (_searchTimer) clearTimeout(_searchTimer)
    })

    onMounted(() => loadPage(page.value))

    watch(
      [page, pageSize, searchQuery, sortBy, sortOrder],
      () => {
        const query = { page: page.value }
        if (pageSize.value !== 18) query.pageSize = pageSize.value
        if (searchQuery.value) query.search = searchQuery.value
        if (sortBy.value !== 'count') query.sortBy = sortBy.value
        if (sortOrder.value !== 'desc') query.order = sortOrder.value
        router.replace({ query })
      },
      { deep: true }
    )

    return {
      store,
      displayGroups,
      togglePin,
      isPinned,
      openPublisher,
      page,
      pageSize,
      loadPage,
      searchQuery,
      sortBy,
      sortByOptions,
      sortOrder,
      sortOrderOptions,
      onSortChange,
      onPageSizeChange,
    }
  },
}
</script>


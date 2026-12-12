<script setup>
import { computed, onMounted, ref } from 'vue'
import { useRouter } from 'vue-router'
import { collectionsApi } from '../api'
import CollectionGroupCard from '../components/CollectionGroupCard.vue'
import { useGroupListPins } from '../composables/useGroupListPins'
import LoadingSpinner from '../components/LoadingSpinner.vue'
import { savedQueuePresetSummary } from '../lib/saved-playback-queues.js'
import { usePlaybackQueueStore } from '../stores/playbackQueue.js'
import { useToastStore } from '../stores/toast.js'

const router = useRouter()
const toastStore = useToastStore()
const playbackQueue = usePlaybackQueueStore()
const { togglePin, isPinned, sortGroups } = useGroupListPins('collections')

const loading = ref(false)
const creating = ref(false)
const createOpen = ref(false)
const createTouched = ref(false)
const collections = ref([])
const newName = ref('')
const newDescription = ref('')

const displayCollections = computed(() => sortGroups(collections.value))

const displayQueues = computed(() =>
  playbackQueue.savedQueuePresets.map((preset) => ({
    id: preset.id,
    name: preset.name,
    item_count: preset.items.length,
    description: savedQueuePresetSummary(preset),
  }))
)

async function loadCollections() {
  loading.value = true
  try {
    const response = await collectionsApi.getList()
    collections.value = Array.isArray(response.data) ? response.data : []
  } catch (err) {
    toastStore.error(err?.message || '無法載入收藏清單')
    collections.value = []
  } finally {
    loading.value = false
  }
  if (!createTouched.value && collections.value.length === 0 && displayQueues.value.length === 0) {
    createOpen.value = true
  }
}

function toggleCreate() {
  createTouched.value = true
  createOpen.value = !createOpen.value
}

async function handleCreate() {
  const name = newName.value.trim()
  if (!name || creating.value) return
  creating.value = true
  try {
    await collectionsApi.create({
      name,
      description: newDescription.value.trim(),
    })
    newName.value = ''
    newDescription.value = ''
    createOpen.value = false
    createTouched.value = true
    toastStore.success(`已建立清單「${name}」`)
    await loadCollections()
  } catch (err) {
    toastStore.error(err?.message || '建立清單失敗')
  } finally {
    creating.value = false
  }
}

function openCollection(item) {
  router.push({ name: 'CollectionDetail', params: { collectionId: String(item.id) } })
}

function openSavedQueue(item) {
  router.push({ name: 'SavedQueueDetail', params: { presetId: item.id } })
}

onMounted(() => {
  playbackQueue.refreshSavedQueuePresets()
  loadCollections()
})
</script>

<template>
  <div class="animate-[fadeIn_0.5s_ease]">
    <div class="mb-8">
      <h1 class="text-[2rem] font-bold text-primary">收藏清單</h1>
      <p class="mt-2 text-base text-muted">
        作品與精華放在作品清單；播放順序與區段放在本機佇列。
      </p>
    </div>

    <section v-if="createOpen" class="mb-8 rounded-2xl border border-white/10 bg-secondary p-5">
      <h2 class="mb-1 text-sm font-medium text-primary">新的作品清單</h2>
      <p class="mb-3 text-sm text-muted">名稱用來分類作品或精華，說明只顯示在這張卡片上。</p>
      <div class="flex flex-col gap-3 sm:flex-row sm:flex-wrap">
        <input
          v-model="newName"
          type="text"
          maxlength="120"
          placeholder="清單名稱，例如：待看"
          class="min-w-0 w-full flex-1 rounded-xl border border-white/10 bg-primary px-4 py-3 text-sm text-primary placeholder:text-muted focus:outline-none focus:ring-2 focus:ring-accent-primary/40 sm:w-auto sm:min-w-[200px]"
          @keydown.enter.prevent="handleCreate"
        />
        <input
          v-model="newDescription"
          type="text"
          placeholder="選填說明"
          class="min-w-0 w-full flex-[2] rounded-xl border border-white/10 bg-primary px-4 py-3 text-sm text-primary placeholder:text-muted focus:outline-none focus:ring-2 focus:ring-accent-primary/40 sm:w-auto sm:min-w-[200px]"
        />
        <button
          type="button"
          class="tw-btn-primary w-full justify-center disabled:opacity-50 sm:w-auto"
          :disabled="creating || !newName.trim()"
          @click="handleCreate"
        >
          {{ creating ? '建立中…' : '建立' }}
        </button>
      </div>
    </section>

    <LoadingSpinner v-if="loading" />

    <template v-else>
      <section class="mb-10">
        <div class="mb-5">
          <div class="flex flex-wrap items-center gap-x-3 gap-y-2">
            <div class="flex items-baseline gap-2">
              <h2 class="text-base font-semibold text-primary">作品清單</h2>
              <span class="text-sm text-muted">{{ displayCollections.length }}</span>
            </div>
            <button type="button" class="tw-card-action-neutral shrink-0 gap-1.5" @click="toggleCreate">
              <svg
                v-if="!createOpen"
                class="h-4 w-4"
                fill="none"
                stroke="currentColor"
                viewBox="0 0 24 24"
                aria-hidden="true"
              >
                <path
                  stroke-linecap="round"
                  stroke-linejoin="round"
                  stroke-width="2"
                  d="M12 5v14M5 12h14"
                />
              </svg>
              <svg
                v-else
                class="h-4 w-4"
                fill="none"
                stroke="currentColor"
                viewBox="0 0 24 24"
                aria-hidden="true"
              >
                <path
                  stroke-linecap="round"
                  stroke-linejoin="round"
                  stroke-width="2"
                  d="M5 15l7-7 7 7"
                />
              </svg>
              {{ createOpen ? '收合' : '建立清單' }}
            </button>
          </div>
          <p class="mt-1 text-sm text-muted">同步保存。可放入整部作品，也可放入劇院裡收藏的精華。</p>
        </div>
        <div v-if="displayCollections.length" class="collection-list-grid">
          <CollectionGroupCard
            v-for="item in displayCollections"
            :key="item.id"
            :collection="item"
            kind="list"
            :pinned="isPinned(item.id)"
            @toggle-pin="togglePin(item.id)"
            @click="openCollection(item)"
          />
        </div>
        <p v-else class="text-sm text-muted">還沒有作品清單。建立之後，從資源卡片或劇院精華加入。</p>
      </section>

      <section>
        <div class="mb-4">
          <div class="flex items-baseline gap-2">
            <h2 class="text-base font-semibold text-primary">本機佇列</h2>
            <span class="text-sm text-muted">{{ displayQueues.length }}</span>
          </div>
          <p class="mt-1 text-sm text-muted">只存在這台裝置，保留播放順序與自訂區段。</p>
        </div>
        <div v-if="displayQueues.length" class="collection-list-grid">
          <CollectionGroupCard
            v-for="item in displayQueues"
            :key="item.id"
            :collection="item"
            kind="queue"
            :show-pin="false"
            @click="openSavedQueue(item)"
          />
        </div>
        <p v-else class="text-sm text-muted">
          還沒有本機佇列。在劇院收藏目前的播放順序，或從作品清單存成佇列。
        </p>
      </section>
    </template>
  </div>
</template>

<style scoped>
.collection-list-grid {
  display: grid;
  max-width: 72rem;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 1rem;
}

@media (max-width: 1199px) {
  .collection-list-grid {
    grid-template-columns: repeat(3, minmax(0, 1fr));
  }
}

@media (max-width: 767px) {
  .collection-list-grid {
    grid-template-columns: 1fr;
    gap: 0.75rem;
  }
}
</style>

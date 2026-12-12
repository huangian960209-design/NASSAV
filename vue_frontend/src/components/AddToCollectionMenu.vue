<script setup>
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import { collectionsApi } from '../api'
import { useToastStore } from '../stores/toast.js'

const props = defineProps({
  avid: {
    type: String,
    required: true,
  },
  compact: {
    type: Boolean,
    default: false,
  },
})

const toastStore = useToastStore()
const open = ref(false)
const loading = ref(false)
const savingId = ref(null)
const collections = ref([])
const memberIds = ref(new Set())
const newListName = ref('')
const creating = ref(false)

const normalizedAvid = computed(() => String(props.avid || '').trim().toUpperCase())

async function refreshMenu() {
  if (!normalizedAvid.value) return
  loading.value = true
  try {
    const [listResp, memberResp] = await Promise.all([
      collectionsApi.getList(),
      collectionsApi.getMembership(normalizedAvid.value),
    ])
    collections.value = Array.isArray(listResp.data) ? listResp.data : []
    const ids = memberResp.data?.collection_ids || []
    memberIds.value = new Set(ids.map((id) => Number(id)))
  } catch (err) {
    toastStore.error(err?.message || '無法載入收藏清單')
    collections.value = []
    memberIds.value = new Set()
  } finally {
    loading.value = false
  }
}

async function toggleOpen() {
  open.value = !open.value
  if (open.value) await refreshMenu()
}

async function toggleMembership(collection) {
  if (!collection?.id || savingId.value) return
  savingId.value = collection.id
  const inList = memberIds.value.has(collection.id)
  try {
    if (inList) {
      await collectionsApi.removeItem(collection.id, normalizedAvid.value)
      memberIds.value.delete(collection.id)
      toastStore.success(`已從「${collection.name}」移除`)
    } else {
      await collectionsApi.addItem(collection.id, normalizedAvid.value)
      memberIds.value.add(collection.id)
      toastStore.success(`已加入「${collection.name}」`)
    }
    memberIds.value = new Set(memberIds.value)
  } catch (err) {
    toastStore.error(err?.message || '更新清單失敗')
  } finally {
    savingId.value = null
  }
}

async function createAndAdd() {
  const name = newListName.value.trim()
  if (!name || creating.value) return
  creating.value = true
  try {
    const created = await collectionsApi.create({ name })
    const collectionId = created.data?.id
    if (!collectionId) throw new Error('建立清單失敗')
    await collectionsApi.addItem(collectionId, normalizedAvid.value)
    newListName.value = ''
    await refreshMenu()
    toastStore.success(`已建立並加入「${name}」`)
  } catch (err) {
    toastStore.error(err?.message || '建立清單失敗')
  } finally {
    creating.value = false
  }
}

watch(
  () => props.avid,
  () => {
    open.value = false
  }
)

onMounted(() => {
  document.addEventListener('click', onDocumentClick)
})

onUnmounted(() => {
  document.removeEventListener('click', onDocumentClick)
})

function onDocumentClick(event) {
  if (!open.value) return
  const root = event.target?.closest?.('[data-collection-menu-root]')
  if (!root) open.value = false
}
</script>

<template>
  <div class="relative" data-collection-menu-root>
    <button
      type="button"
      class="inline-flex items-center justify-center rounded-lg border border-white/10 bg-secondary text-secondary transition-colors duration-200 hover:bg-opacity-80 hover:text-primary"
      :class="compact ? 'h-8 w-8' : 'gap-1.5 px-2.5 py-1.5 text-xs font-medium'"
      title="加入收藏清單"
      aria-label="加入收藏清單"
      @click.stop="toggleOpen"
    >
      <svg
        class="shrink-0"
        :class="compact ? 'h-4 w-4' : 'h-3.5 w-3.5'"
        fill="none"
        stroke="currentColor"
        viewBox="0 0 24 24"
      >
        <path
          stroke-linecap="round"
          stroke-linejoin="round"
          stroke-width="2"
          d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2"
        />
      </svg>
      <span v-if="!compact">清單</span>
    </button>

    <div
      v-if="open"
      data-sliding-glass-ignore
      class="absolute right-0 z-[90] mt-2 w-64 rounded-xl border border-white/10 bg-bg-secondary p-3 shadow-lg"
      @click.stop
    >
      <p class="mb-2 text-xs font-medium text-primary">收藏清單</p>
      <div v-if="loading" class="py-4 text-center text-xs text-muted">載入中…</div>
      <ul v-else class="max-h-48 space-y-1 overflow-y-auto">
        <li v-for="collection in collections" :key="collection.id">
          <button
            type="button"
            class="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-sm transition-colors duration-200 hover:bg-white/5"
            :disabled="savingId === collection.id"
            @click="toggleMembership(collection)"
          >
            <span
              class="flex h-4 w-4 shrink-0 items-center justify-center rounded border border-white/20"
              :class="
                memberIds.has(collection.id)
                  ? 'border-accent-primary bg-accent-primary/20 text-accent-primary'
                  : 'text-transparent'
              "
            >
              <svg class="h-3 w-3" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path
                  stroke-linecap="round"
                  stroke-linejoin="round"
                  stroke-width="3"
                  d="M5 13l4 4L19 7"
                />
              </svg>
            </span>
            <span class="truncate text-primary">{{ collection.name }}</span>
          </button>
        </li>
        <li v-if="collections.length === 0" class="px-2 py-2 text-xs text-muted">尚無清單</li>
      </ul>
      <div class="mt-3 flex gap-2 border-t border-white/10 pt-3">
        <input
          v-model="newListName"
          type="text"
          maxlength="120"
          placeholder="新清單名稱"
          class="min-w-0 flex-1 rounded-lg border border-white/10 bg-primary px-2 py-1.5 text-xs text-primary placeholder:text-muted focus:outline-none focus:ring-2 focus:ring-accent-primary/40"
          @keydown.enter.prevent="createAndAdd"
        />
        <button
          type="button"
          class="shrink-0 rounded-lg bg-accent-primary/15 px-2 py-1.5 text-xs font-medium text-primary transition-colors duration-200 hover:bg-accent-primary/25 disabled:opacity-50"
          :disabled="creating || !newListName.trim()"
          @click="createAndAdd"
        >
          建立
        </button>
      </div>
    </div>
  </div>
</template>

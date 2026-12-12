<script setup>
import { computed, ref, watch } from 'vue'
import { collectionsApi } from '../../api/index.js'
import { useToastStore } from '../../stores/toast.js'

const props = defineProps({
  open: {
    type: Boolean,
    default: false,
  },
  avid: {
    type: String,
    default: '',
  },
  clipStart: {
    type: Number,
    default: 0,
  },
  clipEnd: {
    type: Number,
    default: 0,
  },
})

const emit = defineEmits(['close', 'membership'])

const toastStore = useToastStore()
const loading = ref(false)
const savingId = ref(null)
const creating = ref(false)
const collections = ref([])
const memberIds = ref(new Set())
const newListName = ref('')

const clip = computed(() => ({
  clipStart: Number(props.clipStart) || 0,
  clipEnd: Number(props.clipEnd) || 0,
}))

const rangeLabel = computed(() => `${formatClock(clip.value.clipStart)}–${formatClock(clip.value.clipEnd)}`)

function formatClock(seconds) {
  const total = Math.max(0, Math.floor(Number(seconds) || 0))
  const hours = Math.floor(total / 3600)
  const minutes = Math.floor((total % 3600) / 60)
  const remain = total % 60
  if (hours) {
    return `${hours}:${String(minutes).padStart(2, '0')}:${String(remain).padStart(2, '0')}`
  }
  return `${minutes}:${String(remain).padStart(2, '0')}`
}

function sameClip(entry) {
  return (
    Number(entry?.clip_start).toFixed(3) === clip.value.clipStart.toFixed(3) &&
    Number(entry?.clip_end).toFixed(3) === clip.value.clipEnd.toFixed(3)
  )
}

function publishMembership() {
  emit('membership', [...memberIds.value])
}

async function refresh() {
  if (!props.avid) return
  loading.value = true
  try {
    const [listResp, memberResp] = await Promise.all([
      collectionsApi.getList(),
      collectionsApi.getMembership(props.avid),
    ])
    collections.value = Array.isArray(listResp.data) ? listResp.data : []
    const clips = Array.isArray(memberResp.data?.clips) ? memberResp.data.clips : []
    memberIds.value = new Set(clips.filter(sameClip).map((entry) => Number(entry.collection_id)))
    publishMembership()
  } catch (err) {
    toastStore.error(err?.message || '無法載入收藏清單')
    collections.value = []
    memberIds.value = new Set()
  } finally {
    loading.value = false
  }
}

async function toggleMembership(collection) {
  if (!collection?.id || savingId.value || !props.avid) return
  savingId.value = collection.id
  const inList = memberIds.value.has(collection.id)
  try {
    if (inList) {
      await collectionsApi.removeItem(collection.id, props.avid, clip.value)
      memberIds.value.delete(collection.id)
      toastStore.success(`已從「${collection.name}」移除這段精華`)
    } else {
      await collectionsApi.addItem(collection.id, props.avid, clip.value)
      memberIds.value.add(collection.id)
      toastStore.success(`已把這段精華加入「${collection.name}」`)
    }
    memberIds.value = new Set(memberIds.value)
    publishMembership()
  } catch (err) {
    toastStore.error(err?.message || '更新清單失敗')
  } finally {
    savingId.value = null
  }
}

async function createAndAdd() {
  const name = newListName.value.trim()
  if (!name || creating.value || !props.avid) return
  creating.value = true
  try {
    const created = await collectionsApi.create({ name })
    const collectionId = created.data?.id
    if (!collectionId) throw new Error('建立清單失敗')
    await collectionsApi.addItem(collectionId, props.avid, clip.value)
    newListName.value = ''
    await refresh()
    toastStore.success(`已建立「${name}」並加入這段精華`)
  } catch (err) {
    toastStore.error(err?.message || '建立清單失敗')
  } finally {
    creating.value = false
  }
}

watch(
  () => props.open,
  (isOpen) => {
    if (isOpen) void refresh()
  }
)
</script>

<template>
  <div
    v-if="open"
    class="absolute inset-0 z-[80] flex items-end bg-black/50"
    @pointerdown.stop
    @click.self="emit('close')"
  >
    <section
      class="w-full rounded-t-2xl border border-white/10 bg-black/80 px-4 pb-[max(1rem,env(safe-area-inset-bottom))] pt-4 text-white shadow-lg"
      aria-label="收藏這段精華"
      @click.stop
    >
      <div class="mb-3 flex items-start justify-between gap-3">
        <div class="min-w-0">
          <h2 class="m-0 text-base font-semibold text-white">收藏這段精華</h2>
          <p class="m-0 mt-1 text-sm text-white/80">{{ avid }} · {{ rangeLabel }}</p>
        </div>
        <button
          type="button"
          class="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-white"
          aria-label="關閉收藏清單"
          @click="emit('close')"
        >
          <svg class="h-5 w-5" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
            <path
              stroke-linecap="round"
              stroke-linejoin="round"
              stroke-width="2"
              d="M6 6l12 12M18 6L6 18"
            />
          </svg>
        </button>
      </div>
      <div v-if="loading" class="py-6 text-center text-sm text-white/80">載入中…</div>
      <ul v-else class="m-0 max-h-64 list-none space-y-1 overflow-y-auto p-0">
        <li v-for="collection in collections" :key="collection.id">
          <button
            type="button"
            class="flex w-full items-center gap-3 rounded-lg px-2 py-2 text-left text-sm text-white transition-colors duration-200 hover:bg-white/10"
            :disabled="savingId === collection.id"
            @click="toggleMembership(collection)"
          >
            <span
              class="flex h-5 w-5 shrink-0 items-center justify-center rounded border"
              :class="
                memberIds.has(collection.id)
                  ? 'border-white bg-white text-black'
                  : 'border-white/40 text-transparent'
              "
            >
              <svg class="h-3.5 w-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                <path
                  stroke-linecap="round"
                  stroke-linejoin="round"
                  stroke-width="3"
                  d="M5 13l4 4L19 7"
                />
              </svg>
            </span>
            <span class="truncate">{{ collection.name }}</span>
          </button>
        </li>
        <li v-if="collections.length === 0" class="px-2 py-3 text-sm text-white/80">尚無收藏清單</li>
      </ul>
      <div class="mt-3 flex gap-2 border-t border-white/10 pt-3">
        <input
          v-model="newListName"
          type="text"
          maxlength="120"
          placeholder="新清單名稱"
          class="min-w-0 flex-1 rounded-lg border border-white/10 bg-black px-3 py-2 text-sm text-white placeholder:text-white/50 focus:outline-none"
          @keydown.enter.prevent="createAndAdd"
        />
        <button
          type="button"
          class="shrink-0 rounded-lg bg-white px-3 py-2 text-sm font-medium text-black transition-colors duration-200 hover:bg-white/80 disabled:opacity-40"
          :disabled="creating || !newListName.trim()"
          @click="createAndAdd"
        >
          建立
        </button>
      </div>
    </section>
  </div>
</template>

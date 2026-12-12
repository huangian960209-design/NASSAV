<script setup>
import { ref } from 'vue'
import { useRouter } from 'vue-router'
import { resourceApi } from '../api/index.js'
import { buildResourceListParams } from '../lib/resource-list-params.js'

const props = defineProps({
  filterState: {
    type: Object,
    default: () => ({}),
  },
  disabled: {
    type: Boolean,
    default: false,
  },
})

const emit = defineEmits(['picked', 'error'])

const router = useRouter()
const loading = ref(false)

async function handlePick() {
  if (loading.value || props.disabled) return
  loading.value = true
  try {
    const params = buildResourceListParams(props.filterState)
    const response = await resourceApi.randomPick(params)
    const avid = response.data?.avid
    if (!avid) {
      throw new Error('抽選結果無效')
    }
    emit('picked', response.data)
    await router.push({ name: 'ResourceDetail', params: { avid } })
  } catch (err) {
    const message =
      err.code === 404
        ? '目前篩選條件下沒有可抽選的資源'
        : err.message || '盲盒抽選失敗'
    emit('error', message)
  } finally {
    loading.value = false
  }
}
</script>

<template>
  <button
    type="button"
    class="glass-spring-btn tw-btn inline-flex items-center gap-2 rounded-xl px-4 py-3 disabled:opacity-50 disabled:cursor-not-allowed"
    :disabled="disabled || loading"
    :title="'依目前篩選、觀看狀態與評分加權隨機抽一部'"
    @click="handlePick"
  >
    <svg
      class="w-5 h-5 shrink-0"
      fill="none"
      stroke="currentColor"
      viewBox="0 0 24 24"
      aria-hidden="true"
    >
      <path
        stroke-linecap="round"
        stroke-linejoin="round"
        stroke-width="2"
        d="M20 7l-8-4-8 4m16 0l-8 4m8-4v10l-8 4m0-10L4 7m8 4v10M4 7v10l8 4"
      />
    </svg>
    <span>{{ loading ? '抽選中…' : '盲盒抽選' }}</span>
  </button>
</template>

<script setup lang="ts">
import { onMounted } from 'vue'
import { useRouter } from 'vue-router'

const router = useRouter()

onMounted(() => {
  void router.replace({ path: '/settings', query: { panel: 'focus-training' } })
})
</script>

<template>
  <div
    class="flex min-h-[40vh] items-center justify-center text-sm text-[var(--text-muted)]"
    role="status"
  >
    正在開啟時間訓練設定…
  </div>
</template>

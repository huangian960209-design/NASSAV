<script setup>
import { computed, onBeforeUnmount, onMounted, watch } from 'vue'
import { RouterLink } from 'vue-router'
import { taskApi } from '../../api'
import { useWebSocketStore } from '../../stores/websocket'

const POLLING_INTERVAL = 3000
const MAX_VISIBLE_TASKS = 3

const wsStore = useWebSocketStore()
let pollingTimer = null

const totalCount = computed(() => wsStore.activeCount + wsStore.pendingCount)
const visibleTasks = computed(() => wsStore.activeTasks.slice(0, MAX_VISIBLE_TASKS))

function taskPercent(task) {
  const percent = Number(task?.progress?.percent)
  if (!Number.isFinite(percent)) return null
  return Math.min(100, Math.max(0, percent))
}

async function fetchQueueStatus() {
  try {
    const response = await taskApi.getQueueStatus()
    if (response?.data) wsStore.updateTaskData(response.data)
  } catch {
    // WebSocket 仍會推送更新，輪詢失敗時保留現有資料
  }
}

function startPolling() {
  if (pollingTimer) return
  pollingTimer = setInterval(fetchQueueStatus, POLLING_INTERVAL)
}

function stopPolling() {
  if (!pollingTimer) return
  clearInterval(pollingTimer)
  pollingTimer = null
}

function syncPolling() {
  if (totalCount.value > 0 && !wsStore.connected) startPolling()
  else stopPolling()
}

watch([totalCount, () => wsStore.connected], syncPolling)

onMounted(async () => {
  await fetchQueueStatus()
  syncPolling()
})

onBeforeUnmount(stopPolling)
</script>

<template>
  <div
    class="flex w-full flex-col gap-3 rounded-xl border border-[var(--border-white-10)] bg-[var(--bg-secondary)] p-4 shadow-md"
  >
    <div class="flex items-center justify-between gap-3">
      <div class="flex items-center gap-2">
        <span
          class="flex h-8 w-8 items-center justify-center rounded-lg bg-[color-mix(in_srgb,var(--accent-primary)_15%,transparent)] text-[var(--accent-primary)]"
        >
          <svg class="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path
              stroke-linecap="round"
              stroke-linejoin="round"
              stroke-width="2"
              d="M12 4v11m0 0l-4-4m4 4l4-4M5 20h14"
            />
          </svg>
        </span>
        <div>
          <p class="text-sm font-semibold text-[var(--text-primary)]">下載佇列</p>
          <p class="text-xs text-[var(--text-muted)]">
            <template v-if="totalCount">
              {{ wsStore.activeCount }} 部下載中 · {{ wsStore.pendingCount }} 部等待中
            </template>
            <template v-else>目前沒有下載任務</template>
          </p>
        </div>
      </div>
      <RouterLink
        to="/downloads"
        class="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-medium text-[var(--text-secondary)] no-underline transition-colors duration-200 hover:bg-[var(--bg-white-5)] hover:text-[var(--text-primary)]"
      >
        管理
        <svg class="h-3.5 w-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M9 5l7 7-7 7" />
        </svg>
      </RouterLink>
    </div>

    <ul v-if="visibleTasks.length" class="m-0 flex list-none flex-col gap-3 p-0">
      <li v-for="task in visibleTasks" :key="task.task_id || task.avid">
        <RouterLink
          :to="`/resource/${task.avid}`"
          class="flex flex-col gap-1.5 no-underline"
          :title="task.title || task.avid"
        >
          <div class="flex items-center justify-between gap-2 text-xs">
            <span class="truncate font-medium text-[var(--text-primary)]">
              <span class="text-[var(--accent-primary)]">{{ task.avid }}</span>
              <span v-if="task.title" class="ml-1.5 text-[var(--text-secondary)]">{{
                task.title
              }}</span>
            </span>
            <span class="shrink-0 tabular-nums text-[var(--text-muted)]">
              <template v-if="task.progress?.speed">{{ task.progress.speed }} · </template>
              {{ taskPercent(task) == null ? '準備中' : `${taskPercent(task).toFixed(0)}%` }}
            </span>
          </div>
          <div class="h-1.5 overflow-hidden rounded-full bg-[var(--bg-white-10)]">
            <div
              class="h-full rounded-full bg-[var(--accent-primary)] transition-[width] duration-500"
              :class="{ 'w-1/3 animate-pulse': taskPercent(task) == null }"
              :style="taskPercent(task) == null ? undefined : { width: `${taskPercent(task)}%` }"
            />
          </div>
        </RouterLink>
      </li>
    </ul>
    <p
      v-if="wsStore.activeTasks.length > MAX_VISIBLE_TASKS"
      class="m-0 text-xs text-[var(--text-muted)]"
    >
      另有 {{ wsStore.activeTasks.length - MAX_VISIBLE_TASKS }} 部下載中
    </p>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, onUnmounted, reactive } from 'vue'
import { useRouter } from 'vue-router'
import { useSessionTimer } from '../composables/useSessionTimer'
import { useFocusTrainingStore } from '../stores/focusTraining'
import TrainingActive from './TrainingActive.vue'

const store = useFocusTrainingStore()
const router = useRouter()
const timer = useSessionTimer()
const position = reactive({ x: 24, y: 88 })
const drag = reactive({ active: false, pointerId: 0, offsetX: 0, offsetY: 0 })

const visible = computed(
  () => store.miniWindowVisible && Boolean(store.activeSession || store.latestResult)
)
const compact = computed(() => store.settings.compactWindow)
const windowStyle = computed(() => ({
  left: `${position.x}px`,
  top: `${position.y}px`,
  width: compact.value ? '120px' : '240px',
  minHeight: compact.value ? '48px' : '120px',
}))

function windowWidth(): number {
  return compact.value ? 120 : 240
}

function clampPosition(): void {
  position.x = Math.max(8, Math.min(window.innerWidth - windowWidth() - 8, position.x))
  position.y = Math.max(8, Math.min(window.innerHeight - (compact.value ? 48 : 120) - 8, position.y))
}

function beginDrag(event: PointerEvent): void {
  if (event.button !== 0) return
  drag.active = true
  drag.pointerId = event.pointerId
  drag.offsetX = event.clientX - position.x
  drag.offsetY = event.clientY - position.y
  ;(event.currentTarget as HTMLElement).setPointerCapture(event.pointerId)
}

function moveDrag(event: PointerEvent): void {
  if (!drag.active || event.pointerId !== drag.pointerId) return
  position.x = event.clientX - drag.offsetX
  position.y = event.clientY - drag.offsetY
  clampPosition()
}

function endDrag(event: PointerEvent): void {
  if (!drag.active || event.pointerId !== drag.pointerId) return
  drag.active = false
  const right = window.innerWidth - position.x - windowWidth()
  position.x = position.x <= right ? 8 : window.innerWidth - windowWidth() - 8
  clampPosition()
}

function toggleCompact(): void {
  store.updateSettings({ compactWindow: !compact.value })
  window.requestAnimationFrame(clampPosition)
}

function openTrainer(): void {
  void router.push({ path: '/settings', query: { panel: 'focus-training' } })
}

function recordMiniWindowInteraction(): void {
  if (store.activeSession) store.recordInterruption()
}

onMounted(() => {
  position.x = window.innerWidth - windowWidth() - 24
  window.addEventListener('resize', clampPosition)
})

onUnmounted(() => {
  window.removeEventListener('resize', clampPosition)
})
</script>

<template>
  <aside
    v-if="visible"
    class="fixed z-[1200] overflow-hidden rounded-2xl border border-white/10 bg-[var(--bg-overlay)] text-primary shadow-lg backdrop-blur-xl"
    :style="windowStyle"
    aria-label="時間感知訓練浮動視窗"
    @pointerdown.capture="recordMiniWindowInteraction"
  >
    <header
      class="flex h-8 touch-none select-none items-center justify-between border-b border-white/10 px-2 text-[0.6rem] uppercase tracking-wider text-muted"
      @pointerdown="beginDrag"
      @pointermove="moveDrag"
      @pointerup="endDrag"
      @pointercancel="endDrag"
    >
      <span v-if="!compact">Time Trainer</span>
      <span v-else class="sr-only">Time Trainer</span>
      <div class="ml-auto flex items-center gap-1">
        <button
          type="button"
          class="flex h-6 w-6 items-center justify-center rounded-lg hover:bg-white/5 hover:text-primary"
          :aria-label="compact ? '展開浮動視窗' : '縮小浮動視窗'"
          @pointerdown.stop
          @click="toggleCompact"
        >
          <svg class="h-3 w-3" viewBox="0 0 16 16" fill="none" stroke="currentColor">
            <path v-if="compact" d="M3 6V3h3M10 3h3v3M13 10v3h-3M6 13H3v-3" />
            <path v-else d="M3 8h10" />
          </svg>
        </button>
      </div>
    </header>

    <TrainingActive
      v-if="store.activeSession"
      :session="store.activeSession"
      :displayed-elapsed-seconds="timer.displayedElapsedSeconds.value"
      :deep-focus="store.settings.deepFocus"
      :compact="compact"
      @estimate="timer.finishEstimation"
      @finish="timer.finishEarly"
      @cancel="timer.cancel"
    />
    <button
      v-else-if="store.latestResult"
      type="button"
      class="flex min-h-[5.5rem] w-full flex-col items-center justify-center px-3 text-center"
      :class="{ 'min-h-0': compact }"
      @click="openTrainer"
    >
      <span class="text-[0.65rem] uppercase tracking-[0.2em] text-muted">Session Complete</span>
      <span v-if="!compact" class="mt-2 text-xs text-secondary">開啟結果</span>
    </button>
  </aside>
</template>

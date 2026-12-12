<script setup lang="ts">
import { computed } from 'vue'
import { formatDuration } from '../services/perceptionCalculator'
import type { FocusTrainingSession } from '../types/focusTraining'

const props = defineProps<{
  session: FocusTrainingSession
  displayedElapsedSeconds: number
  deepFocus: boolean
  compact?: boolean
}>()

const emit = defineEmits<{
  estimate: []
  finish: []
  cancel: []
}>()

const targetLabel = computed(() => formatDuration(props.session.targetDuration))
</script>

<template>
  <div
    class="flex h-full min-h-[7.5rem] flex-col items-center justify-center text-center"
    :class="{ 'min-h-0': compact }"
  >
    <template v-if="deepFocus">
      <span class="focus-breathing-dot h-4 w-4 rounded-full bg-accent-tertiary" aria-label="專注中" />
    </template>
    <template v-else>
      <p class="text-[0.65rem] uppercase tracking-[0.28em] text-muted">
        {{ session.mode === 'distorted' ? 'Perceived Time' : 'Focus' }}
      </p>
      <p v-if="session.mode === 'distorted'" class="mt-2 text-2xl font-medium tabular-nums text-primary">
        {{ formatDuration(displayedElapsedSeconds) }}
      </p>
      <p v-else class="mt-2 text-lg font-medium tracking-[0.22em] text-primary">FOCUS</p>
    </template>

    <button
      v-if="session.mode === 'estimation' && !compact"
      type="button"
      class="mt-4 rounded-lg bg-accent-primary px-4 py-2 text-xs font-semibold text-white transition-opacity hover:opacity-80"
      @click="emit('estimate')"
    >
      我覺得 {{ targetLabel }} 到了
    </button>
    <div v-if="!compact" class="mt-4 flex flex-col items-center gap-2">
      <button
        type="button"
        class="rounded-lg border border-white/10 bg-secondary px-4 py-2 text-xs font-medium text-primary transition-colors hover:border-white/20"
        @click="emit('finish')"
      >
        結束 Session
      </button>
      <button
        type="button"
        class="text-[0.65rem] text-muted transition-colors hover:text-secondary"
        @click="emit('cancel')"
      >
        取消 Session
      </button>
    </div>
  </div>
</template>

<style scoped>
.focus-breathing-dot {
  animation: focus-breathe 10s ease-in-out infinite;
}

@keyframes focus-breathe {
  0%,
  100% {
    opacity: 0.3;
    transform: scale(0.75);
  }
  50% {
    opacity: 0.9;
    transform: scale(1.15);
  }
}
</style>

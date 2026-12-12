<script setup lang="ts">
import { computed, onUnmounted, ref, watch } from 'vue'
import { formatDuration, formatSignedDuration } from '../services/perceptionCalculator'
import type { FocusTrainingSession } from '../types/focusTraining'

const props = withDefaults(
  defineProps<{
    session: FocusTrainingSession
    delayedFeedback: boolean
    embedded?: boolean
  }>(),
  { embedded: false }
)

const emit = defineEmits<{
  dismiss: []
}>()

const revealed = ref(!props.delayedFeedback)
let revealHandle: number | null = null

const difference = computed(() => {
  if (props.session.actualDuration === undefined || props.session.subjectiveEstimate === undefined) {
    return null
  }
  return props.session.actualDuration - props.session.subjectiveEstimate
})

function scheduleReveal(): void {
  if (revealHandle !== null) window.clearTimeout(revealHandle)
  revealed.value = !props.delayedFeedback
  if (!revealed.value) {
    revealHandle = window.setTimeout(() => {
      revealed.value = true
      revealHandle = null
    }, 3000)
  }
}

watch(() => props.session.id, scheduleReveal, { immediate: true })

onUnmounted(() => {
  if (revealHandle !== null) window.clearTimeout(revealHandle)
})
</script>

<template>
  <section
    :class="
      embedded
        ? 'rounded-xl border border-white/10 bg-primary p-5 sm:p-6'
        : 'rounded-2xl border border-white/10 bg-secondary p-6 shadow-lg'
    "
  >
    <div
      v-if="!revealed"
      class="flex flex-col items-center justify-center text-center"
      :class="embedded ? 'min-h-48 py-6' : 'min-h-72'"
    >
      <p class="text-xs uppercase tracking-[0.24em] text-muted">Session Complete</p>
      <p class="mt-3 text-primary">讓注意力先離開時間。</p>
    </div>

    <template v-else>
      <p class="text-xs uppercase tracking-[0.24em] text-muted">Time Perception</p>
      <div class="mt-6 grid gap-3 sm:grid-cols-2">
        <div class="rounded-xl bg-primary p-4">
          <p class="text-xs text-muted">Subjective</p>
          <p class="mt-1 text-xl tabular-nums text-primary">
            {{
              session.subjectiveEstimate === undefined
                ? '—'
                : formatDuration(session.subjectiveEstimate)
            }}
          </p>
        </div>
        <div class="rounded-xl bg-primary p-4">
          <p class="text-xs text-muted">Actual</p>
          <p class="mt-1 text-xl tabular-nums text-primary">
            {{ formatDuration(session.actualDuration ?? 0) }}
          </p>
        </div>
        <div class="rounded-xl bg-primary p-4">
          <p class="text-xs text-muted">Difference</p>
          <p class="mt-1 text-xl tabular-nums text-primary">
            {{ difference === null ? '—' : formatSignedDuration(difference) }}
          </p>
        </div>
        <div class="rounded-xl bg-primary p-4">
          <p class="text-xs text-muted">Compression</p>
          <p class="mt-1 text-xl tabular-nums text-primary">
            {{ session.perceptionRatio === undefined ? '—' : `${session.perceptionRatio.toFixed(2)}×` }}
          </p>
        </div>
      </div>

      <p
        v-if="session.subjectiveEstimate !== undefined"
        class="mt-5 text-sm leading-6 text-secondary"
      >
        你感覺經過 {{ formatDuration(session.subjectiveEstimate) }} 時，實際已經過了
        {{ formatDuration(session.actualDuration ?? 0) }}。
      </p>
      <p v-else class="mt-5 text-sm leading-6 text-secondary">
        Session 已依真實時間完成；此模式不產生主觀時間倍率。
      </p>

      <button type="button" class="tw-btn-primary mt-6 w-full justify-center" @click="emit('dismiss')">
        返回設定
      </button>
    </template>
  </section>
</template>

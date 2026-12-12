<script setup lang="ts">
import { formatDuration, formatSignedDuration } from '../services/perceptionCalculator'
import type { FocusTrainingSession } from '../types/focusTraining'

withDefaults(
  defineProps<{
    sessions: readonly FocusTrainingSession[]
    embedded?: boolean
  }>(),
  { embedded: false }
)

const modeLabels: Record<FocusTrainingSession['mode'], string> = {
  hidden: 'Hidden Time',
  distorted: 'Distorted Clock',
  estimation: '時間估測',
  random: 'Random Session',
}

function difference(session: FocusTrainingSession): string {
  if (session.actualDuration === undefined || session.subjectiveEstimate === undefined) return '—'
  return formatSignedDuration(session.actualDuration - session.subjectiveEstimate)
}
</script>

<template>
  <section
    :class="
      embedded
        ? 'rounded-xl border border-white/10 bg-primary p-5 sm:p-6'
        : 'rounded-2xl border border-white/10 bg-secondary p-6 shadow-lg'
    "
  >
    <div class="flex items-start justify-between gap-4">
      <div>
        <p class="text-xs uppercase tracking-[0.22em] text-muted">Training History</p>
        <h2 class="mt-1.5 font-semibold text-primary" :class="embedded ? 'text-lg' : 'text-xl'">
          近期紀錄
        </h2>
      </div>
      <span class="shrink-0 pt-1 text-sm tabular-nums text-muted">{{ sessions.length }} Sessions</span>
    </div>

    <div v-if="sessions.length" class="mt-6 space-y-3">
      <article
        v-for="session in sessions.slice(0, 20)"
        :key="session.id"
        class="grid gap-3 rounded-xl bg-primary p-4 sm:grid-cols-[1.4fr_repeat(3,1fr)]"
      >
        <div>
          <p class="text-sm font-medium text-primary">{{ modeLabels[session.mode] }}</p>
          <p class="mt-1 text-xs text-muted">
            {{ new Date(session.startTime).toLocaleString('zh-TW') }}
          </p>
        </div>
        <div>
          <p class="text-xs text-muted">Actual</p>
          <p class="mt-1 text-sm tabular-nums text-secondary">
            {{ formatDuration(session.actualDuration ?? 0) }}
          </p>
        </div>
        <div>
          <p class="text-xs text-muted">Difference</p>
          <p class="mt-1 text-sm tabular-nums text-secondary">{{ difference(session) }}</p>
        </div>
        <div>
          <p class="text-xs text-muted">Ratio / Interruptions</p>
          <p class="mt-1 text-sm tabular-nums text-secondary">
            {{
              session.perceptionRatio === undefined ? '—' : `${session.perceptionRatio.toFixed(2)}×`
            }}
            / {{ session.interruptions }}
          </p>
        </div>
      </article>
    </div>
    <p
      v-else
      class="mt-6 rounded-lg border border-dashed border-white/10 px-4 py-8 text-center text-sm leading-relaxed text-muted"
    >
      完成第一個 Session 後，時間感知紀錄會顯示在這裡。
    </p>
  </section>
</template>

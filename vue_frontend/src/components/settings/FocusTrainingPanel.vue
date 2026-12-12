<script setup lang="ts">
import { storeToRefs } from 'pinia'
import TrainingHistory from '../../focus-training/components/TrainingHistory.vue'
import TrainingResult from '../../focus-training/components/TrainingResult.vue'
import TrainingSetup from '../../focus-training/components/TrainingSetup.vue'
import { formatDuration } from '../../focus-training/services/perceptionCalculator'
import { useFocusTrainingStore } from '../../focus-training/stores/focusTraining'
import type { FocusTrainingSettings } from '../../focus-training/types/focusTraining'

const store = useFocusTrainingStore()
const { activeSession, history, latestResult, settings, todaySummary } = storeToRefs(store)

function updateSettings(patch: Partial<FocusTrainingSettings>): void {
  store.updateSettings(patch)
}

function startTraining(): void {
  store.startSession(settings.value.mode)
}

function endActiveSession(): void {
  store.endSessionEarly()
}
</script>

<template>
  <div class="flex flex-col gap-8">
    <div class="max-w-3xl space-y-2">
      <h2 class="text-xl font-semibold text-[var(--text-primary)]">時間訓練</h2>
      <p class="text-sm leading-relaxed text-[var(--text-muted)]">
        透過隱藏時間、估測與隨機 Session，觀察主觀時間感受的長期變化。Mini Window
        會在訓練開始後浮於頁面上方；瀏覽器無法隱藏系統工作列時鐘，請自行開啟沉浸模式。
      </p>
    </div>

    <section class="grid gap-4 sm:grid-cols-3">
      <div
        class="flex min-h-24 flex-col justify-between rounded-xl border border-white/10 bg-[var(--bg-white-5)] px-5 py-4"
      >
        <p class="text-xs text-muted">今日訓練次數</p>
        <p class="mt-3 text-2xl font-medium tabular-nums leading-none text-primary">
          {{ todaySummary.sessionCount }}
        </p>
      </div>
      <div
        class="flex min-h-24 flex-col justify-between rounded-xl border border-white/10 bg-[var(--bg-white-5)] px-5 py-4"
      >
        <p class="text-xs text-muted">今日總訓練時間</p>
        <p class="mt-3 text-2xl font-medium tabular-nums leading-none text-primary">
          {{ formatDuration(todaySummary.totalDuration) }}
        </p>
      </div>
      <div
        class="flex min-h-24 flex-col justify-between rounded-xl border border-white/10 bg-[var(--bg-white-5)] px-5 py-4"
      >
        <p class="text-xs text-muted">平均時間感知誤差</p>
        <p class="mt-3 text-2xl font-medium tabular-nums leading-none text-primary">
          {{
            todaySummary.averagePerceptionError === null
              ? '—'
              : formatDuration(todaySummary.averagePerceptionError)
          }}
        </p>
      </div>
    </section>

    <section
      v-if="activeSession"
      class="rounded-xl border border-white/10 bg-primary px-6 py-10 text-center"
    >
      <p class="text-xs uppercase tracking-[0.22em] text-muted">Session Active</p>
      <h3 class="mt-3 text-lg font-semibold text-primary">訓練正在 Mini Window 中進行</h3>
      <p class="mt-3 text-sm text-secondary">
        真實時間與進度已隱藏。切換分頁或視窗會記錄為一次 interruption。
      </p>
      <div class="mt-6 flex flex-wrap items-center justify-center gap-3">
        <button type="button" class="tw-btn-primary px-5 py-2.5 text-sm" @click="endActiveSession">
          結束 Session
        </button>
        <button
          type="button"
          class="rounded-lg border border-white/10 px-5 py-2.5 text-sm text-muted transition-colors hover:border-white/20 hover:text-secondary"
          @click="store.cancelSession"
        >
          取消 Session
        </button>
      </div>
    </section>

    <TrainingResult
      v-else-if="latestResult"
      embedded
      :session="latestResult"
      :delayed-feedback="settings.delayedFeedback"
      @dismiss="store.dismissResult"
    />

    <TrainingSetup
      v-else
      embedded
      :settings="settings"
      @update="updateSettings"
      @start="startTraining"
    />

    <TrainingHistory embedded :sessions="history" />
  </div>
</template>

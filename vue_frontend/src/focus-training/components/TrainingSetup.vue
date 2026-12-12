<script setup lang="ts">
import { computed } from 'vue'
import { perceivedRateSampleRange } from '../services/focusTimerEngine'
import type {
  FocusTrainingMode,
  FocusTrainingSettings,
} from '../types/focusTraining'

const props = withDefaults(
  defineProps<{
    settings: FocusTrainingSettings
    embedded?: boolean
  }>(),
  { embedded: false }
)

const emit = defineEmits<{
  update: [patch: Partial<FocusTrainingSettings>]
  start: []
}>()

const modes: ReadonlyArray<{
  value: FocusTrainingMode
  label: string
  description: string
}> = [
  { value: 'hidden', label: 'Hidden Time', description: '完全隱藏時間，直到 Session 結束。' },
  {
    value: 'distorted',
    label: 'Distorted Clock',
    description: '僅顯示較慢的感知時間，結束仍依真實時間。',
  },
  {
    value: 'estimation',
    label: '時間估測',
    description: '當你覺得目標時間到了，由你主動結束。',
  },
  {
    value: 'random',
    label: 'Random Session',
    description: '系統在範圍內選擇時長，不提前顯示。',
  },
]

const duration = computed({
  get: () => props.settings.durationMinutes,
  set: (value: number) => emit('update', { durationMinutes: clamp(value, 1, 180) }),
})

function clamp(value: number, minimum: number, maximum: number): number {
  const numeric = Number(value)
  return Number.isFinite(numeric) ? Math.min(maximum, Math.max(minimum, numeric)) : minimum
}

function setMode(mode: FocusTrainingMode): void {
  emit('update', { mode })
}

const distortedRateRange = computed(() =>
  perceivedRateSampleRange(props.settings.perceivedRate, props.settings.perceivedRateJitter)
)
</script>

<template>
  <section
    class="flex flex-col"
    :class="
      embedded
        ? 'rounded-xl border border-[var(--border-color)] bg-[var(--bg-secondary)] p-6 sm:p-8'
        : 'rounded-2xl border border-[var(--border-color)] bg-[var(--bg-secondary)] p-6 shadow-lg'
    "
  >
    <div>
      <p class="text-xs uppercase tracking-[0.22em] text-muted">Training Setup</p>
      <h2
        class="mt-1.5 font-semibold text-primary"
        :class="embedded ? 'text-lg' : 'text-xl'"
      >
        建立訓練 Session
      </h2>
    </div>

    <div
      v-if="settings.mode !== 'random'"
      class="mt-8 border-t border-[var(--border-color)] pt-7"
    >
      <label for="training-duration" class="block text-sm font-medium text-secondary">
        實際／目標時間
      </label>
      <div class="mt-3 flex flex-wrap items-center gap-3">
        <input
          id="training-duration"
          v-model.number="duration"
          type="number"
          min="1"
          max="180"
          class="w-28 rounded-lg border border-[var(--border-color)] bg-[var(--bg-secondary)] px-4 py-2.5 font-medium text-[var(--text-primary)]"
        />
        <span class="text-sm text-[var(--text-secondary)]">分鐘（1–180）</span>
      </div>
      <div class="mt-4 flex flex-wrap gap-2.5">
        <button
          v-for="minutes in [10, 20, 30, 45, 60]"
          :key="minutes"
          type="button"
          class="rounded-lg border border-[var(--border-color)] bg-[var(--bg-sunk)] px-3 py-2 text-sm font-medium text-[var(--text-primary)] transition-colors hover:border-[var(--accent-primary)]"
          @click="emit('update', { durationMinutes: minutes })"
        >
          {{ minutes }} min
        </button>
      </div>
    </div>

    <div
      v-else
      class="mt-8 grid gap-5 border-t border-[var(--border-color)] pt-7 sm:grid-cols-2"
    >
      <label class="text-sm text-secondary">
        Minimum（分鐘）
        <input
          :value="settings.randomMinimumMinutes"
          type="number"
          min="1"
          max="180"
          class="mt-2 w-full rounded-lg border border-[var(--border-color)] bg-[var(--bg-secondary)] px-4 py-3 text-[var(--text-primary)]"
          @change="
            emit('update', {
              randomMinimumMinutes: clamp(
                Number(($event.target as HTMLInputElement).value),
                1,
                settings.randomMaximumMinutes
              ),
            })
          "
        />
      </label>
      <label class="text-sm text-secondary">
        Maximum（分鐘）
        <input
          :value="settings.randomMaximumMinutes"
          type="number"
          min="1"
          max="180"
          class="mt-2 w-full rounded-lg border border-[var(--border-color)] bg-[var(--bg-secondary)] px-4 py-3 text-[var(--text-primary)]"
          @change="
            emit('update', {
              randomMaximumMinutes: clamp(
                Number(($event.target as HTMLInputElement).value),
                settings.randomMinimumMinutes,
                180
              ),
            })
          "
        />
      </label>
    </div>

    <div class="mt-8 border-t border-[var(--border-color)] pt-7">
      <p class="text-sm font-medium text-secondary">訓練模式</p>
      <div class="mt-4 grid gap-4 sm:grid-cols-2">
        <button
          v-for="mode in modes"
          :key="mode.value"
          type="button"
          class="min-h-[6.25rem] rounded-xl border p-5 text-left transition-colors"
          :class="
            settings.mode === mode.value
              ? 'border-[var(--accent-primary)] bg-[color-mix(in_srgb,var(--accent-primary)_14%,var(--bg-secondary))]'
              : 'border-[var(--border-color)] bg-[var(--bg-secondary)] hover:border-[var(--accent-primary)]'
          "
          @click="setMode(mode.value)"
        >
          <span class="block font-medium text-[var(--text-primary)]">{{ mode.label }}</span>
          <span class="mt-2 block text-sm leading-relaxed text-[var(--text-secondary)]">{{
            mode.description
          }}</span>
        </button>
      </div>
    </div>

    <div
      v-if="settings.mode === 'distorted'"
      class="mt-8 border-t border-[var(--border-color)] pt-7 text-sm text-[var(--text-primary)]"
    >
      <p v-if="settings.randomPerceivedRate">
        Perceived Speed：隨機（{{ distortedRateRange.min.toFixed(2) }}×–{{
          distortedRateRange.max.toFixed(2)
        }}×）
      </p>
      <p v-else>Perceived Speed：{{ settings.perceivedRate.toFixed(2) }}×</p>
      <input
        :value="settings.perceivedRate"
        type="range"
        min="0.25"
        max="1"
        step="0.05"
        class="mt-3 block w-full accent-[var(--accent-primary)]"
        @input="
          emit('update', {
            perceivedRate: Number(($event.target as HTMLInputElement).value),
          })
        "
      />
      <label
        class="mt-4 flex cursor-pointer items-center gap-3 rounded-lg border border-[var(--border-color)] bg-[var(--bg-sunk)] px-4 py-3.5 text-sm text-[var(--text-primary)]"
      >
        <input
          :checked="settings.randomPerceivedRate"
          type="checkbox"
          class="h-4 w-4 accent-[var(--accent-primary)]"
          @change="
            emit('update', {
              randomPerceivedRate: ($event.target as HTMLInputElement).checked,
            })
          "
        />
        隨機倍數（開始時在範圍內抽樣，不顯示精確倍率）
      </label>
      <label
        v-if="settings.randomPerceivedRate"
        class="mt-4 block text-sm text-secondary"
      >
        隨機幅度 ±{{ settings.perceivedRateJitter.toFixed(2) }}
        <input
          :value="settings.perceivedRateJitter"
          type="range"
          min="0.05"
          max="0.35"
          step="0.05"
          class="mt-3 block w-full accent-[var(--accent-primary)]"
          @input="
            emit('update', {
              perceivedRateJitter: Number(($event.target as HTMLInputElement).value),
            })
          "
        />
      </label>
      <span class="mt-2 block text-sm text-[var(--text-secondary)]">
        畫面顯示的是 Perceived Time，不可用於行程、鬧鐘或截止時間。
      </span>
    </div>

    <div class="mt-8 border-t border-[var(--border-color)] pt-7">
      <p class="text-sm font-medium text-secondary">訓練選項</p>
      <div class="mt-4 grid gap-3 sm:grid-cols-2">
        <label
          class="flex cursor-pointer items-center gap-3 rounded-lg border border-[var(--border-color)] bg-[var(--bg-sunk)] px-4 py-3.5 text-sm font-medium text-[var(--text-primary)]"
        >
          <input
            :checked="settings.delayedFeedback"
            type="checkbox"
            class="h-4 w-4 accent-[var(--accent-primary)]"
            @change="
              emit('update', {
                delayedFeedback: ($event.target as HTMLInputElement).checked,
              })
            "
          />
          Delayed Feedback
        </label>
        <label
          class="flex cursor-pointer items-center gap-3 rounded-lg border border-[var(--border-color)] bg-[var(--bg-sunk)] px-4 py-3.5 text-sm font-medium text-[var(--text-primary)]"
        >
          <input
            :checked="settings.deepFocus"
            type="checkbox"
            class="h-4 w-4 accent-[var(--accent-primary)]"
            @change="
              emit('update', {
                deepFocus: ($event.target as HTMLInputElement).checked,
              })
            "
          />
          Deep Focus
        </label>
      </div>

      <button
        type="button"
        class="tw-btn-primary mt-6 w-full justify-center py-3.5"
        @click="emit('start')"
      >
        開始訓練
      </button>
    </div>
  </section>
</template>

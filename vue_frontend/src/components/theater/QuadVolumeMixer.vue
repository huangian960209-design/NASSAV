<script setup>
defineProps({
  open: {
    type: Boolean,
    default: true,
  },
  masterVolume: {
    type: Number,
    default: 100,
  },
  /** @type {import('vue').PropType<number[]>} */
  slotVolumes: {
    type: Array,
    default: () => [100, 100, 100, 100],
  },
  /** @type {import('vue').PropType<string[]>} */
  slotLabels: {
    type: Array,
    default: () => ['左上', '右上', '左下', '右下'],
  },
  /** 單格音效或全部靜音時，該路目前不會出聲 */
  /** @type {import('vue').PropType<boolean[]>} */
  slotForcedMute: {
    type: Array,
    default: () => [false, false, false, false],
  },
  allSoundEnabled: {
    type: Boolean,
    default: false,
  },
})

const emit = defineEmits([
  'toggle-open',
  'update-master',
  'update-slot',
  'toggle-master',
  'toggle-slot',
  'enable-all',
])

function onMasterInput(event) {
  const target = event.target
  if (!(target instanceof HTMLInputElement)) return
  emit('update-master', target.value)
}

function onSlotInput(slot, event) {
  const target = event.target
  if (!(target instanceof HTMLInputElement)) return
  emit('update-slot', { slot, value: target.value })
}
</script>

<template>
  <section
    v-if="open"
    class="max-h-[min(24rem,46vh)] shrink-0 overflow-y-auto rounded-xl border border-[var(--border-color)] bg-[var(--bg-secondary)] p-3 shadow-md"
    aria-label="四格音量"
  >
        <div class="mb-3 flex items-center justify-between gap-2">
          <h3 class="m-0 text-sm font-semibold text-[var(--text-primary)]">音量</h3>
          <button
            type="button"
            class="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-[var(--bg-sunk)] text-[var(--text-secondary)] transition-colors duration-200 hover:text-[var(--text-primary)]"
            aria-label="收合音量"
            title="收合"
            @click="emit('toggle-open')"
          >
            <svg class="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path
                stroke-linecap="round"
                stroke-linejoin="round"
                stroke-width="2"
                d="M19 9l-7 7-7-7"
              />
            </svg>
          </button>
        </div>

        <div class="flex items-center gap-2">
          <button
            type="button"
            class="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[var(--bg-sunk)] text-[var(--text-secondary)] transition-colors duration-200 hover:text-[var(--text-primary)]"
            :aria-label="masterVolume > 0 ? '總音量靜音' : '恢復總音量'"
            @click="emit('toggle-master')"
          >
            <svg
              v-if="masterVolume > 0"
              class="h-4 w-4"
              fill="none"
              stroke="currentColor"
              viewBox="0 0 24 24"
              aria-hidden="true"
            >
              <path
                stroke-linecap="round"
                stroke-linejoin="round"
                stroke-width="2"
                d="M15.536 8.464a5 5 0 010 7.072M5.586 15H5a1 1 0 01-1-1v-4a1 1 0 011-1h.586l4.707-4.707A1 1 0 0112 3.586v16.828a1 1 0 01-1.707.707L5.586 15z"
              />
            </svg>
            <svg
              v-else
              class="h-4 w-4"
              fill="none"
              stroke="currentColor"
              viewBox="0 0 24 24"
              aria-hidden="true"
            >
              <path
                stroke-linecap="round"
                stroke-linejoin="round"
                stroke-width="2"
                d="M5.586 15H5a1 1 0 01-1-1v-4a1 1 0 011-1h.586l4.707-4.707A1 1 0 0112 3.586v16.828a1 1 0 01-1.707.707L5.586 15z"
              />
              <path
                stroke-linecap="round"
                stroke-linejoin="round"
                stroke-width="2"
                d="M17 14l2-2m0 0l2-2m-2 2l-2-2m2 2l2 2"
              />
            </svg>
          </button>
          <label class="flex min-w-0 flex-1 items-center gap-2">
            <span class="w-[4.75rem] shrink-0 text-xs font-medium text-[var(--text-primary)]"
              >總音量</span
            >
            <input
              class="quad-volume-range min-w-0 flex-1 cursor-pointer"
              type="range"
              min="0"
              max="100"
              step="1"
              :value="masterVolume"
              aria-label="總音量"
              @input="onMasterInput"
            />
            <span
              class="w-8 shrink-0 text-right text-xs font-medium tabular-nums text-[var(--text-secondary)]"
              >{{ masterVolume }}</span
            >
          </label>
        </div>

        <div class="my-2 border-t border-[var(--border-color)]"></div>

        <div class="flex flex-col gap-2">
          <div
            v-for="(volume, slot) in slotVolumes"
            :key="slot"
            class="flex items-center gap-2"
            :class="{ 'opacity-60': slotForcedMute[slot] }"
          >
            <button
              type="button"
              class="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[var(--bg-sunk)] text-[var(--text-secondary)] transition-colors duration-200 hover:text-[var(--text-primary)]"
              :aria-label="volume > 0 ? `音頻 ${slot + 1} 靜音` : `恢復音頻 ${slot + 1}`"
              @click="emit('toggle-slot', slot)"
            >
              <svg
                v-if="volume > 0"
                class="h-4 w-4"
                fill="none"
                stroke="currentColor"
                viewBox="0 0 24 24"
                aria-hidden="true"
              >
                <path
                  stroke-linecap="round"
                  stroke-linejoin="round"
                  stroke-width="2"
                  d="M11 5L6 9H3v6h3l5 4V5z"
                />
              </svg>
              <svg
                v-else
                class="h-4 w-4"
                fill="none"
                stroke="currentColor"
                viewBox="0 0 24 24"
                aria-hidden="true"
              >
                <path
                  stroke-linecap="round"
                  stroke-linejoin="round"
                  stroke-width="2"
                  d="M11 5L6 9H3v6h3l5 4V5z"
                />
                <path
                  stroke-linecap="round"
                  stroke-linejoin="round"
                  stroke-width="2"
                  d="M16 9l4 6m0-6l-4 6"
                />
              </svg>
            </button>
            <label class="flex min-w-0 flex-1 items-center gap-2">
              <span class="flex w-[4.75rem] shrink-0 items-baseline gap-1">
                <span class="text-xs font-medium text-[var(--text-primary)]">音頻 {{ slot + 1 }}</span>
                <span class="text-[11px] text-[var(--text-muted)]">{{ slotLabels[slot] }}</span>
              </span>
              <input
                class="quad-volume-range min-w-0 flex-1 cursor-pointer"
                type="range"
                min="0"
                max="100"
                step="1"
                :value="volume"
                :aria-label="`音頻 ${slot + 1} ${slotLabels[slot] || ''}`"
                @input="onSlotInput(slot, $event)"
              />
              <span
                class="w-8 shrink-0 text-right text-xs font-medium tabular-nums text-[var(--text-secondary)]"
                >{{ volume }}</span
              >
            </label>
          </div>
        </div>

        <p
          v-if="!allSoundEnabled"
          class="m-0 mt-3 text-xs leading-relaxed text-[var(--text-secondary)]"
        >
          目前只有音效格出聲，各路拉桿仍會記住音量。
        </p>
        <button
          v-if="!allSoundEnabled"
          type="button"
          class="mt-2 w-full rounded-lg bg-[var(--accent-primary)] px-3 py-2 text-sm font-medium text-[var(--on-accent)] transition-colors duration-200 hover:brightness-110"
          @click="emit('enable-all')"
        >
          四路同時出聲
        </button>
      </section>

      <button
        v-else
        type="button"
        class="inline-flex w-full shrink-0 items-center justify-center gap-1.5 rounded-xl border border-[var(--border-color)] bg-[var(--bg-secondary)] px-3 py-2 text-sm font-medium text-[var(--text-primary)] shadow-md transition-colors duration-200 hover:bg-[var(--bg-sunk)]"
        aria-label="展開音量"
        title="總音量與音頻 1–4"
        @click="emit('toggle-open')"
      >
        <svg
          class="h-4 w-4"
          fill="none"
          stroke="currentColor"
          viewBox="0 0 24 24"
          aria-hidden="true"
        >
          <path
            stroke-linecap="round"
            stroke-linejoin="round"
            stroke-width="2"
            d="M15.536 8.464a5 5 0 010 7.072M5.586 15H5a1 1 0 01-1-1v-4a1 1 0 011-1h.586l4.707-4.707A1 1 0 0112 3.586v16.828a1 1 0 01-1.707.707L5.586 15z"
          />
        </svg>
        音量
        <span class="tabular-nums text-[var(--text-secondary)]">{{ masterVolume }}</span>
      </button>
</template>

<style scoped>
.quad-volume-range {
  appearance: none;
  height: 0.375rem;
  margin: 0;
  background: transparent;
}

.quad-volume-range::-webkit-slider-runnable-track {
  height: 0.375rem;
  border-radius: 9999px;
  background: color-mix(in srgb, var(--text-primary) 18%, var(--bg-sunk));
}

.quad-volume-range::-webkit-slider-thumb {
  appearance: none;
  width: 1rem;
  height: 1rem;
  margin-top: -0.3125rem;
  border: 0;
  border-radius: 9999px;
  background: var(--accent-primary);
}

.quad-volume-range::-moz-range-track {
  height: 0.375rem;
  border: 0;
  border-radius: 9999px;
  background: color-mix(in srgb, var(--text-primary) 18%, var(--bg-sunk));
}

.quad-volume-range::-moz-range-thumb {
  width: 1rem;
  height: 1rem;
  border: 0;
  border-radius: 9999px;
  background: var(--accent-primary);
}
</style>

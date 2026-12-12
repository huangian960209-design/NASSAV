<script setup>
import { computed } from 'vue'
import {
  extractNoteTimelineMarkers,
  getTimelineRangeColorStyles,
  splitNoteByTimestamps,
} from '../lib/timestamps'

const props = defineProps({
  text: {
    type: String,
    default: '',
  },
  /** 顯示 × 並可從備註移除時間戳／區段 */
  removable: {
    type: Boolean,
    default: false,
  },
})

const emit = defineEmits(['timestamp-click', 'timestamp-remove'])

const segments = computed(() => splitNoteByTimestamps(props.text || ''))

const rangeColorIndexByRaw = computed(() => {
  const map = new Map()
  for (const item of extractNoteTimelineMarkers(props.text || '')) {
    if (item.kind === 'range' && item.raw) {
      map.set(item.raw, item.colorIndex ?? 0)
    }
  }
  return map
})

function rangeStyle(raw) {
  const colorIndex = rangeColorIndexByRaw.value.get(raw) ?? 0
  return getTimelineRangeColorStyles(colorIndex)
}

function onPointClick(seg, event) {
  event.stopPropagation()
  emit('timestamp-click', { seconds: seg.seconds, display: seg.display, raw: seg.value })
}

function onRangeClick(seg, event, target) {
  event.stopPropagation()
  const seconds = target === 'end' ? seg.endSeconds : seg.startSeconds
  const part = target === 'end' ? seg.display.split('~')[1] : seg.display.split('~')[0]
  emit('timestamp-click', {
    seconds,
    display: part,
    raw: seg.value,
    range: {
      startSeconds: seg.startSeconds,
      endSeconds: seg.endSeconds,
      display: seg.display,
    },
  })
}

function onRemove(seg, event) {
  event.stopPropagation()
  emit('timestamp-remove', { raw: seg.value, display: seg.display })
}
</script>

<template>
  <span class="whitespace-pre-wrap break-words">
    <template v-for="(seg, index) in segments" :key="index">
      <span v-if="seg.type === 'text'">{{ seg.value }}</span>
      <span
        v-else-if="seg.type === 'range'"
        class="note-range-inline inline-flex flex-wrap items-center gap-0.5 align-baseline rounded-md px-0.5"
        :style="rangeStyle(seg.value)"
      >
        <button
          type="button"
          class="font-medium underline underline-offset-2 transition-opacity duration-200 hover:opacity-80"
          :style="{ color: 'var(--range-pin-start)' }"
          :title="`跳轉至區段開始 ${seg.display}`"
          @click="onRangeClick(seg, $event, 'start')"
        >
          [{{ seg.display.split('~')[0] }}
        </button>
        <span :style="{ color: 'var(--range-color)' }">~</span>
        <button
          type="button"
          class="font-medium underline underline-offset-2 transition-opacity duration-200 hover:opacity-80"
          :style="{ color: 'var(--range-pin-end)' }"
          :title="`跳轉至區段結束 ${seg.display}`"
          @click="onRangeClick(seg, $event, 'end')"
        >
          {{ seg.display.split('~')[1] }}]
        </button>
        <button
          v-if="removable"
          type="button"
          class="note-ts-remove ml-0.5 inline-flex h-4 w-4 shrink-0 items-center justify-center rounded transition-colors duration-200"
          :title="`移除區段 ${seg.display}`"
          :aria-label="`移除區段 ${seg.display}`"
          @click="onRemove(seg, $event)"
        >
          <svg class="h-3 w-3" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
            <path
              stroke-linecap="round"
              stroke-linejoin="round"
              stroke-width="2"
              d="M6 18L18 6M6 6l12 12"
            />
          </svg>
        </button>
      </span>
      <span v-else class="note-point-inline inline-flex items-center gap-0.5 align-baseline">
        <button
          type="button"
          class="font-medium text-accent-secondary underline decoration-accent-secondary/40 underline-offset-2 transition-colors duration-200 hover:text-accent-primary hover:decoration-accent-primary/60"
          :title="`跳轉至 ${seg.display}`"
          @click="onPointClick(seg, $event)"
        >
          {{ seg.value }}
        </button>
        <button
          v-if="removable"
          type="button"
          class="note-ts-remove inline-flex h-4 w-4 shrink-0 items-center justify-center rounded text-text-muted transition-colors duration-200 hover:text-accent-danger"
          :title="`移除 ${seg.display}`"
          :aria-label="`移除 ${seg.display}`"
          @click="onRemove(seg, $event)"
        >
          <svg class="h-3 w-3" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
            <path
              stroke-linecap="round"
              stroke-linejoin="round"
              stroke-width="2"
              d="M6 18L18 6M6 6l12 12"
            />
          </svg>
        </button>
      </span>
    </template>
  </span>
</template>

<style scoped>
.note-range-inline {
  background: var(--range-band);
  box-shadow: inset 0 0 0 1px var(--range-band-edge);
}

.note-ts-remove {
  color: var(--text-muted);
}

.note-ts-remove:hover {
  color: var(--accent-danger);
}

.note-range-inline .note-ts-remove:hover {
  color: var(--range-color);
  filter: brightness(1.15);
}
</style>

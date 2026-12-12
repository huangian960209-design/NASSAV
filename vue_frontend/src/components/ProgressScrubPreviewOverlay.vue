<script setup>
import { ref, toRef } from 'vue'
import { useProgressScrubPreview } from '../composables/useProgressScrubPreview.js'

const previewCanvasRef = ref(null)
let dragPointerId = null

function startScrub(event) {
  if (!event.isPrimary || event.button !== 0) return
  event.preventDefault()
  event.currentTarget.setPointerCapture(event.pointerId)
  dragPointerId = event.pointerId
  seekMainVideoToPointer(event, true)
}

function moveScrub(event) {
  if (dragPointerId === event.pointerId) seekMainVideoToPointer(event, true)
  else if (dragPointerId === null) handleScrubPointerMove(event)
}

function endScrub(event) {
  if (dragPointerId !== event.pointerId) return
  if (event.type === 'pointerup') seekMainVideoToPointer(event, true)
  dragPointerId = null
  if (event.currentTarget.hasPointerCapture(event.pointerId)) {
    event.currentTarget.releasePointerCapture(event.pointerId)
  }
}

const props = defineProps({
  streamUrl: {
    type: String,
    default: '',
  },
  duration: {
    type: Number,
    default: 0,
  },
  videoRef: {
    type: [Object, null],
    default: null,
  },
  hostRef: {
    type: [Object, null],
    default: null,
  },
  enabled: {
    type: Boolean,
    default: true,
  },
  /** 預覽框底緣距 host 底緣（px），避開原生進度條 */
  previewBottom: {
    type: Number,
    default: 48,
  },
})

const {
  scrubActive,
  previewLoading,
  previewRatio,
  previewLeftPx,
  previewVideoRef,
  formattedPreviewTime,
  formattedPreviewDecodedTime,
  formattedMainCurrentTime,
  formattedMainSeekedTime,
  hasMainSeekResult,
  mainPlayheadRatio,
  previewWidthPx,
  previewHeightPx,
  trackLeftInsetPx,
  trackRightInsetPx,
  handleScrubPointerMove,
  seekMainVideoToPointer,
} = useProgressScrubPreview({
  streamUrl: toRef(props, 'streamUrl'),
  duration: toRef(props, 'duration'),
  videoRef: toRef(props, 'videoRef'),
  hostRef: toRef(props, 'hostRef'),
  previewCanvasRef,
  enabled: toRef(props, 'enabled'),
})
</script>

<template>
  <div class="pointer-events-none absolute inset-0 z-[25]" aria-hidden="true">
    <video
      ref="previewVideoRef"
      class="progress-scrub-preview-engine"
      muted
      playsinline
      preload="metadata"
      tabindex="-1"
    />
    <div
      v-if="duration > 0"
      class="pointer-events-auto absolute bottom-2 h-6 touch-none select-none cursor-pointer"
      :style="{ left: `${trackLeftInsetPx}px`, right: `${trackRightInsetPx}px` }"
      @pointermove.stop="moveScrub"
      @pointerdown.stop="startScrub"
      @pointerup.stop="endScrub"
      @pointercancel.stop="endScrub"
      @lostpointercapture="endScrub"
      @click.stop
    >
      <div
        v-if="scrubActive"
        class="pointer-events-none absolute inset-x-0 top-1/2 h-1 -translate-y-1/2 rounded-full bg-white/35 shadow-md"
      >
        <span
          class="absolute top-1/2 h-4 w-1 -translate-x-1/2 -translate-y-1/2 rounded-full bg-accent-secondary"
          :style="{ left: `${mainPlayheadRatio * 100}%` }"
        />
        <span
          class="absolute top-1/2 h-5 w-1 -translate-x-1/2 -translate-y-1/2 rounded-full bg-accent-primary"
          :style="{ left: `${previewRatio * 100}%` }"
        />
      </div>
      <div
        v-if="scrubActive"
        class="absolute bottom-3 left-0 flex items-center gap-2 whitespace-nowrap rounded-lg border border-white/10 bg-secondary px-2 py-1 text-[11px] shadow-md"
      >
        <span class="text-accent-secondary">目前 {{ formattedMainCurrentTime }}</span>
        <span class="text-accent-primary">指向 {{ formattedPreviewTime }}</span>
        <span class="text-text-muted">預覽取幀 {{ formattedPreviewDecodedTime }}</span>
        <span v-if="hasMainSeekResult" class="text-text-muted">
          主片跳轉 {{ formattedMainSeekedTime }}
        </span>
      </div>
    </div>
    <div
      v-if="scrubActive && duration > 0"
      class="progress-scrub-preview absolute"
      :style="{
        left: `${previewLeftPx}px`,
        bottom: `calc(${Math.max(0, previewBottom)}px + env(safe-area-inset-bottom, 0px))`,
        width: `${previewWidthPx}px`,
      }"
      role="tooltip"
      :aria-label="`預覽 ${formattedPreviewTime}`"
    >
      <div class="overflow-hidden rounded-lg border border-white/10 bg-secondary shadow-lg">
        <div
          class="relative bg-black"
          :style="{ width: `${previewWidthPx}px`, height: `${previewHeightPx}px` }"
        >
          <canvas
            ref="previewCanvasRef"
            class="h-full w-full object-contain"
            :width="previewWidthPx"
            :height="previewHeightPx"
          />
          <div
            v-if="previewLoading"
            class="absolute inset-0 flex items-center justify-center bg-black/45"
          >
            <span
              class="h-6 w-6 animate-spin rounded-full border-2 border-white/25 border-t-accent-primary"
            />
          </div>
        </div>
        <p class="m-0 px-2 py-1.5 text-center text-xs font-medium tabular-nums text-text-primary">
          {{ formattedPreviewTime }}
        </p>
      </div>
    </div>
  </div>
</template>

<style scoped>
.progress-scrub-preview-engine {
  position: absolute;
  width: 1px;
  height: 1px;
  opacity: 0;
  pointer-events: none;
  overflow: hidden;
}
</style>

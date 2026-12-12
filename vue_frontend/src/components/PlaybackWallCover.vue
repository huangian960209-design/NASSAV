<script setup>
import { ref, toRef, watch } from 'vue'
import { useCardHoverPreview } from '../composables/useCardHoverPreview.js'
import { WALL_PREVIEW_MAX_CONCURRENT } from '../lib/card-hover-preview-session.js'

const props = defineProps({
  avid: {
    type: String,
    default: '',
  },
  src: {
    type: String,
    default: '',
  },
  alt: {
    type: String,
    default: '',
  },
  enabled: {
    type: Boolean,
    default: true,
  },
  dimmed: {
    type: Boolean,
    default: false,
  },
})

const rootRef = ref(null)
const previewVideoRef = ref(null)

const emit = defineEmits(['active-change'])

const { previewVisible, canUsePreview, onPointerEnter, onPointerLeave } = useCardHoverPreview({
  avid: toRef(() => props.avid),
  enabled: toRef(() => props.enabled),
  rootRef,
  videoRef: previewVideoRef,
  repeat: true,
  pauseOffscreen: true,
  maxConcurrent: WALL_PREVIEW_MAX_CONCURRENT,
})

watch(previewVisible, (active) => emit('active-change', active))
</script>

<template>
  <div
    ref="rootRef"
    class="absolute inset-0"
    @pointerenter="onPointerEnter"
    @pointerleave="onPointerLeave"
  >
    <img
      :src="src"
      :alt="alt"
      class="h-full w-full object-cover"
      :class="dimmed ? 'scale-105 blur-md' : ''"
      draggable="false"
    />
    <video
      v-if="canUsePreview && previewVisible"
      ref="previewVideoRef"
      class="absolute inset-0 h-full w-full object-cover"
      muted
      playsinline
      preload="none"
      tabindex="-1"
      aria-hidden="true"
    />
  </div>
</template>

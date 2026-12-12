<script setup>
import { computed, nextTick, ref, watch, onBeforeUnmount } from 'vue'
import { subtitleCarouselOptions, subtitleCarouselRelease } from '../lib/subtitle-carousel.js'
const props = defineProps({
  modelValue: { type: String, default: '' },
  options: { type: Array, default: () => [] },
})
const emit = defineEmits(['update:modelValue', 'change'])
const label = ref(null)
const viewport = ref(null)
const choices = computed(() => subtitleCarouselOptions(props.options))
const index = computed(() =>
  Math.max(
    0,
    choices.value.findIndex((option) => option.value === props.modelValue)
  )
)
const current = computed(() => choices.value[index.value])
const displayed = ref('關閉字幕')
let pointer = null
let origin = 0
let offset = 0
let animation = null
let generation = 0
let direction = 1
function reset() {
  if (label.value) {
    label.value.style.transform = ''
    label.value.style.opacity = ''
  }
  offset = 0
}
function cancel(resetPosition = true) {
  generation++
  animation?.cancel()
  animation = null
  if (resetPosition) reset()
}
async function transition(text) {
  const from = label.value?.style.transform || 'translateX(0px)'
  const opacity = Number(label.value?.style.opacity || 1)
  cancel(false)
  const token = generation
  const node = label.value
  const reduced = globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches
  if (!node?.animate || reduced) {
    displayed.value = text
    reset()
    return
  }
  try {
    if (displayed.value === text) {
      animation = node.animate(
        [
          { transform: from, opacity },
          { transform: 'translateX(0px)', opacity: 1 },
        ],
        { duration: 220, easing: 'ease-out', fill: 'forwards' }
      )
      await animation.finished
      if (token === generation) {
        animation.cancel()
        animation = null
        reset()
      }
      return
    }
    const width = Math.max(1, viewport.value.clientWidth)
    animation = node.animate(
      [
        { transform: from, opacity },
        { transform: `translateX(${-direction * width}px)`, opacity: 0 },
      ],
      { duration: 110, easing: 'ease-out', fill: 'forwards' }
    )
    await animation.finished
    if (token !== generation) return
    displayed.value = text
    await nextTick()
    if (token !== generation) return
    animation.cancel()
    animation = node.animate(
      [
        { transform: `translateX(${direction * width}px)`, opacity: 0 },
        { transform: 'translateX(0px)', opacity: 1 },
      ],
      { duration: 110, easing: 'ease-out', fill: 'forwards' }
    )
    await animation.finished
    if (token === generation) {
      animation.cancel()
      animation = null
      reset()
    }
  } catch {
    if (token === generation) reset()
  }
}
watch(() => current.value.label, transition, { immediate: true })
function step(delta) {
  if (pointer !== null) return
  const next = Math.min(choices.value.length - 1, Math.max(0, index.value + delta))
  if (next === index.value) {
    void transition(current.value.label)
    return
  }
  direction = delta > 0 ? 1 : -1
  const value = choices.value[next].value
  emit('update:modelValue', value)
  emit('change', value)
}
function down(event) {
  if (choices.value.length < 2 || !event.isPrimary || event.button !== 0) return
  cancel()
  displayed.value = current.value.label
  pointer = event.pointerId
  origin = event.clientX
  event.currentTarget.setPointerCapture(pointer)
}
function move(event) {
  if (pointer !== event.pointerId) return
  offset = event.clientX - origin
  const width = Math.max(1, viewport.value.clientWidth)
  label.value.style.transform = `translateX(${Math.max(-width, Math.min(width, offset))}px)`
  label.value.style.opacity = String(Math.max(0.2, 1 - Math.abs(offset) / width))
}
function end(event) {
  if (pointer !== event.pointerId) return
  const delta = offset
  pointer = null
  if (event.currentTarget.hasPointerCapture(event.pointerId))
    event.currentTarget.releasePointerCapture(event.pointerId)
  const next =
    event.type === 'pointerup'
      ? subtitleCarouselRelease(
          index.value,
          choices.value.length,
          delta,
          viewport.value.clientWidth
        )
      : index.value
  if (next !== index.value) step(next - index.value)
  else void transition(current.value.label)
}
onBeforeUnmount(() => {
  pointer = null
  cancel()
})
</script>
<template>
  <div
    class="flex h-10 w-full min-w-0 items-center overflow-hidden rounded-lg border border-white/10 bg-secondary text-primary"
    role="group"
    aria-label="字幕選擇"
    @keydown.left.prevent="step(-1)"
    @keydown.right.prevent="step(1)"
  >
    <button
      type="button"
      class="flex h-10 w-9 shrink-0 items-center justify-center text-muted transition-colors duration-200 hover:text-primary disabled:opacity-30"
      aria-label="上一種字幕"
      :disabled="index === 0"
      @click="step(-1)"
    >
      <svg class="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor">
        <path d="m14 6-6 6 6 6" stroke-width="1.5" />
      </svg>
    </button>
    <div
      ref="viewport"
      class="flex h-full min-w-0 flex-1 touch-pan-y select-none items-center justify-center overflow-hidden"
      @pointerdown="down"
      @pointermove="move"
      @pointerup="end"
      @pointercancel="end"
      @lostpointercapture="end"
    >
      <span ref="label" class="block w-full truncate px-2 text-center text-sm" aria-live="polite">{{
        displayed
      }}</span>
    </div>
    <button
      type="button"
      class="flex h-10 w-9 shrink-0 items-center justify-center text-muted transition-colors duration-200 hover:text-primary disabled:opacity-30"
      aria-label="下一種字幕"
      :disabled="index >= choices.length - 1"
      @click="step(1)"
    >
      <svg class="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor">
        <path d="m10 6 6 6-6 6" stroke-width="1.5" />
      </svg>
    </button>
  </div>
</template>

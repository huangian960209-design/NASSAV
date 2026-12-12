<script setup>
import { ref } from 'vue'
import { useSlidingGlass } from '../composables/useSlidingGlass.js'

const props = defineProps({
  mode: {
    type: String,
    default: 'active',
    validator: (value) => value === 'active' || value === 'hover',
  },
  activeSelector: {
    type: String,
    default: '[data-glass-active]',
  },
  trigger: {
    type: [String, Number, Boolean],
    default: '',
  },
})

const containerRef = ref(null)
const glassRef = ref(null)

useSlidingGlass({
  containerRef,
  glassRef,
  mode: props.mode,
  activeSelector: props.activeSelector,
  trigger: () => props.trigger,
})
</script>

<template>
  <div
    ref="containerRef"
    class="sliding-glass-group"
    :class="mode === 'hover' ? 'is-hover' : 'is-active'"
  >
    <span
      ref="glassRef"
      class="sliding-glass"
      :class="mode === 'hover' ? 'is-overlay' : 'glass-pick'"
      aria-hidden="true"
    />
    <slot />
  </div>
</template>

<style scoped>
.sliding-glass-group {
  position: relative;
}

.sliding-glass {
  position: absolute;
  top: 0;
  left: 0;
  z-index: 0;
  width: 0;
  height: 0;
  opacity: 0;
  border-radius: var(--radius-md);
  pointer-events: none;
  transform-origin: center center;
  will-change: translate, scale;
  transition: opacity var(--duration-fast) var(--ease-standard);
}

.sliding-glass.is-overlay {
  z-index: 3;
  background:
    linear-gradient(180deg, var(--glass-sheen), transparent 55%),
    color-mix(in srgb, var(--glass-pick-fill) 28%, transparent);
  box-shadow:
    inset 0 0 0 1px var(--glass-pick-line),
    var(--glass-pick-shadow);
  -webkit-backdrop-filter: none;
  backdrop-filter: none;
}

.sliding-glass-group.is-active :deep(button),
.sliding-glass-group.is-active :deep(a) {
  position: relative;
  z-index: 1;
}

.sliding-glass-group.is-hover :deep(button:disabled) {
  pointer-events: none;
}
</style>

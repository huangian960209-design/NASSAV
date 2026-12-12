<script setup>
defineProps({
  pinned: {
    type: Boolean,
    default: false,
  },
})

const emit = defineEmits(['toggle'])

function onClick(event) {
  event.stopPropagation()
  emit('toggle')
}
</script>

<template>
  <button
    type="button"
    class="group-card-pin"
    :class="{ 'group-card-pin--active': pinned }"
    :title="pinned ? '取消置頂' : '置頂'"
    :aria-label="pinned ? '取消置頂' : '置頂'"
    :aria-pressed="pinned"
    @click="onClick"
  >
    <svg
      v-if="pinned"
      class="w-4 h-4 text-accent-primary"
      viewBox="0 0 24 24"
      fill="currentColor"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
    >
      <path
        d="M12 17.27L18.18 21l-1.64-7.03L22 9.24l-7.19-.61L12 2 9.19 8.63 2 9.24l5.46 4.73L5.82 21 12 17.27z"
      />
    </svg>
    <svg
      v-else
      class="w-4 h-4 text-text-muted"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      stroke-width="1.75"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
    >
      <path
        stroke-linecap="round"
        stroke-linejoin="round"
        d="M12 17.27L18.18 21l-1.64-7.03L22 9.24l-7.19-.61L12 2 9.19 8.63 2 9.24l5.46 4.73L5.82 21 12 17.27z"
      />
    </svg>
  </button>
</template>

<style scoped>
.group-card-pin {
  position: absolute;
  top: 4px;
  right: 4px;
  z-index: 1;
  display: flex;
  align-items: center;
  justify-content: center;
  width: 28px;
  height: 28px;
  border-radius: 8px;
  border: 1px solid transparent;
  background: var(--bg-secondary);
  opacity: 0;
  pointer-events: none;
  transition:
    opacity 0.18s ease,
    background-color 0.18s ease,
    border-color 0.18s ease;
}

.group-card-pin--active {
  border-color: color-mix(in srgb, var(--accent-primary) 35%, transparent);
  background: color-mix(in srgb, var(--accent-primary) 12%, var(--bg-secondary));
}

.group-card-pin:focus-visible {
  opacity: 1;
  pointer-events: auto;
}

.group-card-pin:hover {
  background: var(--bg-overlay);
  border-color: var(--border-color);
}

.group-card-pin--active:hover {
  border-color: color-mix(in srgb, var(--accent-primary) 45%, transparent);
}
</style>

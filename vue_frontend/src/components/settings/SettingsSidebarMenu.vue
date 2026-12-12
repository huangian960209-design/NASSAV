<script setup>
defineProps({
  items: {
    type: Array,
    required: true,
  },
  activeId: {
    type: String,
    required: true,
  },
})

const emit = defineEmits(['select'])
</script>

<template>
  <div class="tw-surface-overlay rounded-xl p-2">
    <div
      v-for="item in items"
      :key="item.id"
      class="flex min-h-12 items-center gap-3 px-4 py-3 rounded-lg cursor-pointer transition-all duration-200"
      :style="
        activeId === item.id
          ? 'background: rgba(255,107,107,0.1); color: var(--accent-primary);'
          : 'color: var(--text-muted);'
      "
      @click="emit('select', item.id)"
    >
      <svg
        v-if="item.id === 'remote-access'"
        class="w-6 h-6 shrink-0"
        fill="none"
        stroke="currentColor"
        viewBox="0 0 24 24"
        aria-hidden="true"
      >
        <path stroke-width="1.8" d="M8 4h8v6H8zM4 17h4v4H4zm12 0h4v4h-4zM12 10v4M6 17v-3h12v3" />
      </svg>
      <span
        v-else
        class="inline-flex h-6 w-6 shrink-0 items-center justify-center text-xl leading-none"
        >{{ item.icon }}</span
      >
      <span class="font-medium">{{ item.name }}</span>
    </div>
  </div>
</template>

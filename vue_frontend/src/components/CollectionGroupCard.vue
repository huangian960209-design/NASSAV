<template>
  <div
    class="collection-card"
    role="button"
    tabindex="0"
    :aria-label="collection.name"
    @click="$emit('click')"
    @keydown.enter.prevent="$emit('click')"
    @keydown.space.prevent="$emit('click')"
  >
    <GroupCardPinButton v-if="showPin" :pinned="pinned" @toggle="$emit('toggle-pin')" />
    <div class="collection-name">{{ collection.name }}</div>
    <div class="collection-count">{{ countLabel }}</div>
    <p v-if="collection.description" class="collection-desc">{{ collection.description }}</p>
  </div>
</template>

<script setup>
import { computed } from 'vue'
import GroupCardPinButton from './GroupCardPinButton.vue'

const props = defineProps({
  collection: { type: Object, required: true },
  pinned: { type: Boolean, default: false },
  showPin: { type: Boolean, default: true },
  kind: {
    type: String,
    default: 'list',
    validator: (value) => value === 'list' || value === 'queue',
  },
})

defineEmits(['click', 'toggle-pin'])

const countLabel = computed(() => {
  const count = Number(props.collection?.item_count) || 0
  return props.kind === 'queue' ? `共 ${count} 部` : `共 ${count} 項`
})
</script>

<style scoped>
.collection-card {
  position: relative;
  min-width: 0;
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  justify-content: flex-start;
  height: 100%;
  min-height: 7.25rem;
  padding: 16px;
  border-radius: var(--radius-lg);
  cursor: pointer;
  background: var(--card-bg);
  border: 1px solid var(--border-color);
  box-shadow: var(--shadow-sm);
  transition:
    box-shadow var(--duration-fast) var(--ease-standard),
    border-color var(--duration-fast) var(--ease-standard),
    background-color var(--duration-fast) var(--ease-standard);
}

.collection-card:hover {
  border-color: color-mix(in srgb, var(--accent-primary) 35%, var(--border-color));
  box-shadow: var(--shadow-md);
  background: var(--bg-secondary);
}

.collection-card:hover :deep(.group-card-pin),
.collection-card:focus-within :deep(.group-card-pin) {
  opacity: 1;
  pointer-events: auto;
}

.collection-name {
  max-width: 100%;
  overflow-wrap: anywhere;
  font-size: 1rem;
  font-weight: 600;
  line-height: 1.4;
  color: var(--text-primary);
  text-align: left;
}

.collection-count {
  margin-top: 4px;
  font-size: 0.85rem;
  color: var(--text-muted);
}

.collection-desc {
  width: 100%;
  margin-top: auto;
  padding-top: 12px;
  overflow: hidden;
  font-size: 0.75rem;
  line-height: 1.4;
  color: var(--text-secondary);
  text-align: left;
  text-overflow: ellipsis;
  white-space: nowrap;
}
</style>

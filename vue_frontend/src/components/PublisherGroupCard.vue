<template>
  <div class="publisher-card" @click="$emit('click')">
    <GroupCardPinButton :pinned="pinned" @toggle="$emit('toggle-pin')" />
    <div class="publisher-icon">
      <div class="icon-circle" :style="{ backgroundColor: bgColor }">
        <span class="icon-text">{{ iconText }}</span>
      </div>
    </div>
    <div class="publisher-name">
      {{ publisher.name }}
    </div>
    <div class="publisher-count">共有 {{ publisher.resource_count }} 部作品</div>
  </div>
</template>

<script>
import GroupCardPinButton from './GroupCardPinButton.vue'

export default {
  name: 'PublisherGroupCard',
  components: { GroupCardPinButton },
  props: {
    publisher: { type: Object, required: true },
    pinned: { type: Boolean, default: false },
  },
  emits: ['click', 'toggle-pin'],
  computed: {
    iconText() {
      const n = this.publisher && this.publisher.name ? this.publisher.name.trim() : ''
      return n ? n.substring(0, 2) : '發行'
    },
    bgColor() {
      return 'var(--bg-secondary)'
    },
  },
}
</script>

<style scoped>
.publisher-card {
  position: relative;
  min-width: 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: flex-start;
  padding: 12px;
  border: 1px solid var(--border-color);
  border-radius: var(--radius-lg);
  cursor: pointer;
  background: var(--card-bg);
  box-shadow: var(--shadow-sm);
  transition:
    border-color var(--duration-fast) var(--ease-standard),
    box-shadow var(--duration-fast) var(--ease-standard),
    background-color var(--duration-fast) var(--ease-standard);
}

.publisher-icon {
  margin-bottom: 10px;
}

.icon-circle {
  width: 72px;
  height: 72px;
  border-radius: 50%;
  display: flex;
  align-items: center;
  justify-content: center;
  border: 1px solid var(--border-color);
}

.icon-text {
  font-size: 1.1rem;
  font-weight: 600;
  color: var(--text-primary);
}

.publisher-name {
  max-width: 100%;
  overflow-wrap: anywhere;
  text-align: center;
  font-size: 0.95rem;
  font-weight: 500;
  color: var(--text-primary);
  margin-bottom: 6px;
  line-height: 1.35;
}

.publisher-count {
  font-size: 0.8rem;
  color: var(--text-muted);
}

.publisher-card:hover {
  border-color: color-mix(in srgb, var(--accent-primary) 35%, var(--border-color));
  box-shadow: var(--shadow-md);
  background: var(--bg-secondary);
}

.publisher-card:hover :deep(.group-card-pin),
.publisher-card:focus-within :deep(.group-card-pin) {
  opacity: 1;
  pointer-events: auto;
}
</style>

<template>
  <div class="series-card" @click="$emit('click')">
    <GroupCardPinButton :pinned="pinned" @toggle="$emit('toggle-pin')" />
    <div class="series-icon">
      <div class="icon-circle" :style="{ backgroundColor: bgColor }">
        <span class="icon-text">{{ iconText }}</span>
      </div>
    </div>
    <div class="series-name">
      {{ series.name }}
    </div>
    <div class="series-count">共有 {{ series.resource_count }} 部作品</div>
  </div>
</template>

<script>
import GroupCardPinButton from './GroupCardPinButton.vue'

export default {
  name: 'SeriesGroupCard',
  components: { GroupCardPinButton },
  props: {
    series: { type: Object, required: true },
    pinned: { type: Boolean, default: false },
  },
  emits: ['click', 'toggle-pin'],
  computed: {
    iconText() {
      const n = this.series && this.series.name ? this.series.name.trim() : ''
      return n ? n.substring(0, 2) : '系列'
    },
    bgColor() {
      return 'var(--bg-secondary)'
    },
  },
}
</script>

<style scoped>
.series-card {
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

.series-icon {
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

.series-name {
  max-width: 100%;
  overflow-wrap: anywhere;
  text-align: center;
  font-size: 0.95rem;
  font-weight: 500;
  color: var(--text-primary);
  margin-bottom: 6px;
  line-height: 1.35;
}

.series-count {
  font-size: 0.8rem;
  color: var(--text-muted);
}

.series-card:hover {
  border-color: color-mix(in srgb, var(--accent-primary) 35%, var(--border-color));
  box-shadow: var(--shadow-md);
  background: var(--bg-secondary);
}

.series-card:hover :deep(.group-card-pin),
.series-card:focus-within :deep(.group-card-pin) {
  opacity: 1;
  pointer-events: auto;
}
</style>

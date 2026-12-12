<script setup>
import { computed } from 'vue'

const props = defineProps({
  rating: {
    type: Number,
    default: 0,
  },
  compact: {
    type: Boolean,
    default: false,
  },
})

const ratingText = computed(
  () =>
    ({
      1: '一星',
      2: '兩星',
      3: '三星',
      4: '四星',
    })[props.rating] || ''
)
</script>

<template>
  <span
    v-if="rating > 0"
    class="inline-flex shrink-0 items-center rounded-lg border border-accent-primary/25 bg-accent-primary/10 font-medium text-accent-primary"
    :class="compact ? 'px-2 py-2 text-xs' : 'px-2.5 py-2 text-sm'"
    :title="`評價 ${rating} 星`"
    :aria-label="`評價 ${rating} 星`"
  >
    {{ ratingText }}
  </span>
</template>

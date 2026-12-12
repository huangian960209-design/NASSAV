<script setup>
defineProps({
  modelValue: {
    type: Number,
    default: 0,
  },
  disabled: {
    type: Boolean,
    default: false,
  },
})

const emit = defineEmits(['update:modelValue'])

const maxStars = 4

function setRating(star) {
  emit('update:modelValue', star)
}

function toggleRating(star) {
  emit('update:modelValue', star)
}
</script>

<template>
  <div class="flex flex-wrap items-center gap-2">
    <button
      type="button"
      class="rounded-lg px-2 py-1 text-sm text-secondary transition-colors duration-200 hover:bg-white/5 hover:text-primary disabled:cursor-not-allowed disabled:opacity-50"
      :class="modelValue === 0 ? 'bg-white/10 text-primary font-medium' : ''"
      :disabled="disabled"
      title="清除評價"
      @click="setRating(0)"
    >
      未評
    </button>
    <button
      v-for="star in maxStars"
      :key="star"
      type="button"
      class="rounded-lg px-1.5 py-1 text-xl leading-none transition-transform duration-200 hover:scale-110 active:scale-95 disabled:cursor-not-allowed disabled:opacity-50"
      :class="modelValue >= star ? 'text-accent-primary' : 'text-muted'"
      :disabled="disabled"
      :title="`${star} 星`"
      @click="toggleRating(modelValue === star ? 0 : star)"
    >
      ★
    </button>
    <span class="text-xs text-muted">（1–4 星）</span>
  </div>
</template>

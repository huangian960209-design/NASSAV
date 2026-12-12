<script setup>
import { computed } from 'vue'
import CustomSelect from './CustomSelect.vue'

const props = defineProps({
  modelValue: {
    type: String,
    default: '',
  },
  regions: {
    type: Array,
    default: () => [],
  },
})

const emit = defineEmits(['update:modelValue'])

const options = computed(() => {
  const names = props.regions.filter((name) => typeof name === 'string' && name.trim())
  if (props.modelValue && !names.includes(props.modelValue)) {
    names.unshift(props.modelValue)
  }
  return [
    { value: 'all', label: '所有地區' },
    ...names.map((name) => ({ value: name, label: name })),
  ]
})

function onChange(value) {
  emit('update:modelValue', value === 'all' ? '' : String(value))
}
</script>

<template>
  <div class="region-filter">
    <CustomSelect
      :model-value="modelValue || 'all'"
      :options="options"
      size="sm"
      full-width
      @update:model-value="onChange"
    />
  </div>
</template>

<style scoped>
.region-filter {
  min-width: 0;
  width: 100%;
  max-width: none;
}

@media (min-width: 640px) {
  .region-filter {
    width: auto;
    min-width: 8.5rem;
    max-width: 14rem;
  }
}
</style>

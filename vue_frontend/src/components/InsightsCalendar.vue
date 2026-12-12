<script setup>
import { computed } from 'vue'
import { calendarWeeks, durationLabel } from '../lib/insights-presentation.js'
const props = defineProps({ start: { type: String, required: true }, end: { type: String, required: true }, timeline: { type: Object, default: () => ({}) } })
const weeks = computed(() => calendarWeeks(props.start, props.end, props.timeline))
const maximum = computed(() => Math.max(1, ...Object.values(props.timeline)))
</script>
<template>
  <div class="overflow-x-auto pb-2" aria-label="每日觀看日曆熱力圖">
    <div class="flex min-w-max gap-2">
      <div class="grid gap-1 pt-6 text-xs text-text-muted" style="grid-template-rows:repeat(7,12px)"><span v-for="day in ['一','二','三','四','五','六','日']" :key="day">{{ day }}</span></div>
      <div v-for="(week,index) in weeks" :key="index" class="flex flex-col gap-1">
        <span class="h-5 text-xs text-text-muted">{{ week.find(day => day.month)?.month || '' }}</span>
        <span v-for="day in week" :key="day.date" class="h-3 w-3 rounded-sm bg-accent-primary" :style="{opacity: !day.valid ? 0 : day.seconds ? 0.3 + 0.7 * day.seconds / maximum : 0.08}" :title="`${day.date} · ${durationLabel(day.seconds)}`" />
      </div>
    </div>
    <div class="mt-4 flex items-center justify-end gap-2 text-xs text-text-muted"><span>較少</span><span v-for="opacity in [0.08,0.3,0.6,1]" :key="opacity" class="h-3 w-3 rounded-sm bg-accent-primary" :style="{opacity}" /><span>較多</span></div>
  </div>
</template>

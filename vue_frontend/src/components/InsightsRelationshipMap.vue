<script setup>
import { computed, ref } from 'vue'
import { durationLabel } from '../lib/insights-presentation.js'
const props = defineProps({ edges: { type: Array, default: () => [] } })
const focused = ref('')
const zoom = ref(1)
const expanded = ref(false)
const nodes = computed(() => {
  const weights = new Map()
  for (const edge of props.edges) for (const [kind, name] of [['person', edge.person], ['tag', edge.tag]]) {
    const key = `${kind}:${name}`
    const node = weights.get(key) || { key, name, kind, seconds: 0 }
    node.seconds += Number(edge.seconds) || 0
    weights.set(key, node)
  }
  const result = [...weights.values()].sort((a,b) => b.seconds - a.seconds).slice(0, expanded.value ? 24 : 12)
  const max = Math.max(1,...result.map(node => node.seconds))
  return result.map((node,index) => ({ ...node, x: 400 + 270 * Math.cos(index / result.length * Math.PI * 2 - Math.PI / 2), y: 220 + 160 * Math.sin(index / result.length * Math.PI * 2 - Math.PI / 2), radius: 9 + 17 * Math.sqrt(node.seconds / max) }))
})
const links = computed(() => props.edges.map(edge => ({...edge, from: nodes.value.find(node => node.key === `person:${edge.person}`), to: nodes.value.find(node => node.key === `tag:${edge.tag}`)})).filter(edge => edge.from && edge.to))
const maxWeight = computed(() => Math.max(1,...links.value.map(edge => edge.seconds)))
const active = edge => !focused.value || edge.from.key === focused.value || edge.to.key === focused.value
</script>
<template>
  <div class="flex flex-col gap-3">
    <p v-if="!edges.length" class="text-text-muted">累積有人物與標籤的觀看紀錄後，這裡會呈現你的影片宇宙。</p>
    <ul v-else-if="nodes.length < 4" class="flex flex-col gap-3">
      <li v-for="edge in edges" :key="`${edge.person}:${edge.tag}`" class="flex justify-between gap-4"><span>{{ edge.person }} → {{ edge.tag }}</span><span class="text-text-secondary">{{ durationLabel(edge.seconds) }}</span></li>
    </ul>
    <template v-else>
      <div class="flex flex-wrap justify-end gap-2">
        <button class="rounded-lg border border-white/10 px-3 py-2" aria-label="縮小關聯圖" @click="zoom = Math.max(0.75, zoom - 0.25)">−</button>
        <button class="rounded-lg border border-white/10 px-3 py-2" aria-label="放大關聯圖" @click="zoom = Math.min(2, zoom + 0.25)">+</button>
        <button class="rounded-lg border border-white/10 px-3 py-2" @click="zoom = 1; focused = ''">重設</button>
        <button class="rounded-lg border border-white/10 px-3 py-2" :aria-expanded="expanded" @click="expanded = !expanded; focused = ''">{{ expanded ? '收合' : '展開' }}</button>
      </div>
      <div class="overflow-auto rounded-xl bg-bg-primary">
        <svg viewBox="0 0 800 440" class="h-auto min-w-[600px] w-full text-accent-primary" role="group" aria-label="人物與標籤觀看關聯圖">
          <g :transform="`translate(${400 * (1 - zoom)} ${220 * (1 - zoom)}) scale(${zoom})`">
            <line v-for="edge in links" :key="`${edge.person}:${edge.tag}`" :x1="edge.from.x" :y1="edge.from.y" :x2="edge.to.x" :y2="edge.to.y" stroke="currentColor" :stroke-width="1 + 5 * edge.seconds / maxWeight" :opacity="active(edge) ? 0.35 : 0.04"><title>{{ edge.person }} → {{ edge.tag }} · {{ durationLabel(edge.seconds) }}</title></line>
            <g v-for="node in nodes" :key="node.key" tabindex="0" role="button" :aria-label="`${node.kind === 'person' ? '人物' : '標籤'} ${node.name} ${durationLabel(node.seconds)}`" :aria-pressed="focused === node.key" class="cursor-pointer outline-none" @click="focused = focused === node.key ? '' : node.key" @keydown.enter.prevent="focused = focused === node.key ? '' : node.key" @keydown.space.prevent="focused = focused === node.key ? '' : node.key">
              <circle :cx="node.x" :cy="node.y" :r="node.radius" fill="currentColor" :opacity="node.kind === 'person' ? 0.9 : 0.45" :stroke="focused === node.key ? 'var(--text-primary)' : 'none'" stroke-width="3" />
              <text :x="node.x" :y="node.y + node.radius + 19" text-anchor="middle" fill="var(--text-primary)" class="text-sm">{{ node.name.length > 14 ? node.name.slice(0,13) + '…' : node.name }}<title>{{ node.name }} · {{ durationLabel(node.seconds) }}</title></text>
            </g>
          </g>
        </svg>
      </div>
    </template>
    <p v-if="edges.length" class="text-xs text-text-muted">節點大小與連線粗細代表有效播放時間。點選節點聚焦關聯；最多顯示 {{ expanded ? 24 : 12 }} 個節點。</p>
  </div>
</template>

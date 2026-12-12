<script setup>
import { computed, ref } from 'vue'
import { usePlaybackProgress } from '../composables/usePlaybackProgress.js'
import { usePrivateViewing } from '../composables/usePrivateViewing.js'
import { insightsApi, resourceApi } from '../api/index.js'
import { recordInsight } from '../lib/insights-collector.js'
import SubtitlePanel from './SubtitlePanel.vue'

const props = defineProps({
  target: { type: String, required: true },
  start: { type: Number, default: 0 },
  end: { type: Number, default: 0 },
})
const video = ref(null)
const { privateViewing, togglePrivate } = usePrivateViewing()
const repeatSegment = ref(false)
const isX = computed(() => props.target.startsWith('x:'))
const source = computed(() =>
  isX.value
    ? `/nassav/api/xvideos/${encodeURIComponent(props.target.slice(2))}/stream`
    : `/nassav/api/downloads/${encodeURIComponent(props.target)}/stream`
)
usePlaybackProgress(
  computed(() => props.target),
  video,
  {
    save: (target, payload) =>
      isX.value
        ? insightsApi.saveXProgress(target, payload)
        : resourceApi.updateStatus(target, payload),
    progressUrl: isX.value
      ? (target) => `/nassav/api/xvideos/${encodeURIComponent(target.slice(2))}/progress`
      : undefined,
  }
)
function ready() {
  if (video.value && props.start > 0) video.value.currentTime = props.start
}
function boundary() {
  if (props.end > props.start && video.value?.currentTime >= props.end) {
    video.value.pause()
    if (repeatSegment.value) {
      recordInsight('SEGMENT_LOOP', props.target)
      video.value.currentTime = props.start
      void video.value.play().catch(() => {})
    }
  }
}
function playing() {
  if (props.end > props.start) recordInsight('SEGMENT_PLAY', props.target)
}
</script>

<template>
  <section class="flex flex-col gap-3 rounded-lg border border-white/10 bg-bg-secondary p-4">
    <div class="flex flex-wrap items-center justify-between gap-3 text-text-secondary">
      <span>站內播放 · {{ target }}</span>
      <label class="flex items-center gap-2">
        <input v-model="privateViewing" type="checkbox" @change="togglePrivate" />
        隱私觀看（本次瀏覽不記錄洞察）
      </label>
      <label v-if="end > start" class="flex items-center gap-2"
        ><input v-model="repeatSegment" type="checkbox" />循環此區間</label
      >
    </div>
    <video
      :key="source"
      ref="video"
      :src="source"
      controls
      playsinline
      preload="metadata"
      class="max-h-[70vh] w-full rounded-lg bg-bg-primary"
      @loadedmetadata="ready"
      @timeupdate="boundary"
      @playing="playing"
    />
    <p class="text-sm text-text-muted">播放進度仍由原有功能儲存；隱私模式僅暫停洞察記錄。</p>
    <SubtitlePanel v-if="video" :target="target" :video="video" />
  </section>
</template>

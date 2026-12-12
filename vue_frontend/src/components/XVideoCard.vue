<script setup>
import { computed } from 'vue'
import { RouterLink } from 'vue-router'
import StarRatingDisplay from './StarRatingDisplay.vue'
import { xVideoApi } from '../api'

const props = defineProps({
  video: {
    type: Object,
    required: true,
  },
})

const coverUrl = computed(() =>
  props.video.has_cover ? xVideoApi.coverUrl(props.video.id) : ''
)

const heading = computed(() => {
  const caption = String(props.video.title || '').trim()
  if (caption) return caption
  const file = String(props.video.relative_path || '').split('/').pop() || ''
  return file.replace(/\.[^.]+$/, '') || file
})

const creatorLabel = computed(() => {
  const names = (props.video.creators || []).map((item) => item.name).filter(Boolean)
  return names.join('、')
})

function formatDuration(seconds) {
  const total = Number(seconds)
  if (!Number.isFinite(total) || total <= 0) return ''
  const minutes = Math.floor(total / 60)
  const remain = Math.floor(total % 60)
  return `${minutes}:${String(remain).padStart(2, '0')}`
}
</script>

<template>
  <RouterLink
    :to="{ name: 'XVideoDetail', params: { videoId: String(video.id) } }"
    class="flex w-full flex-col overflow-hidden rounded-lg border border-white/10 bg-bg-secondary shadow-md transition-colors duration-200 hover:bg-opacity-80"
  >
    <div class="relative aspect-video w-full overflow-hidden bg-bg-primary">
      <img
        v-if="coverUrl"
        :src="coverUrl"
        alt=""
        class="absolute inset-0 h-full w-full object-cover"
      />
      <div v-else class="absolute inset-0 flex items-center justify-center text-sm text-text-muted">
        無封面
      </div>
      <span
        v-if="formatDuration(video.duration)"
        class="absolute bottom-2 right-2 rounded-lg bg-bg-secondary/90 px-2 py-1 text-xs text-text-primary"
      >
        {{ formatDuration(video.duration) }}
      </span>
      <span
        v-if="!video.file_exists"
        class="absolute left-2 top-2 rounded-lg border border-white/10 bg-bg-secondary px-2 py-1 text-xs text-text-secondary"
      >
        缺檔
      </span>
    </div>
    <div class="flex flex-col gap-2 p-4">
      <div class="flex items-start justify-between gap-2">
        <h2 class="line-clamp-2 text-base font-medium text-text-primary">{{ heading }}</h2>
        <StarRatingDisplay :rating="video.rating" compact />
      </div>
      <p class="truncate text-sm text-text-secondary">{{ creatorLabel || '未指定創作者' }}</p>
      <p v-if="video.is_favorite" class="text-xs text-accent-primary">已喜歡</p>
    </div>
  </RouterLink>
</template>

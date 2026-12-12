<script setup>
import { computed } from 'vue'
import { RouterLink, useRoute } from 'vue-router'
import { resourceApi } from '../../api'
import { formatLastWatchedLabel } from '../../lib/playback-progress.js'
import { pickRelatedWorkTitle } from '../../lib/related-recommendations.js'
import { formatVideoTime } from '../../lib/video-seek.js'
import { useSettingsStore } from '../../stores/settings'

const props = defineProps({
  resource: {
    type: Object,
    required: true,
  },
})

const route = useRoute()
const settingsStore = useSettingsStore()

const coverUrl = computed(
  () => props.resource.thumbnail_url || resourceApi.getCoverUrl(props.resource.avid, 'medium')
)

const title = computed(() => pickRelatedWorkTitle(props.resource, settingsStore.displayTitle))

const position = computed(() => Math.max(0, Number(props.resource.playback_position_seconds) || 0))
const duration = computed(() => Math.max(0, Number(props.resource.duration) || 0))

const progressPercent = computed(() => {
  if (props.resource.watched && position.value === 0) return 100
  if (!duration.value) return null
  return Math.min(100, (position.value / duration.value) * 100)
})

const progressLabel = computed(() => {
  if (props.resource.watched && position.value === 0) return '已看完'
  if (!position.value) return ''
  const watchedAt = formatVideoTime(position.value)
  return duration.value ? `${watchedAt} / ${formatVideoTime(duration.value)}` : `看到 ${watchedAt}`
})

const lastWatchedLabel = computed(() => formatLastWatchedLabel(props.resource.last_watched_at))
</script>

<template>
  <RouterLink
    :to="{ path: `/resource/${resource.avid}`, query: { from: route.fullPath } }"
    class="group flex w-72 shrink-0 snap-start flex-col overflow-hidden rounded-xl border border-[var(--border-white-10)] bg-[var(--bg-secondary)] no-underline shadow-md transition-colors duration-200 hover:border-[color-mix(in_srgb,var(--accent-primary)_45%,transparent)]"
  >
    <div class="relative aspect-video overflow-hidden bg-[var(--bg-white-5)]">
      <img
        :src="coverUrl"
        :alt="resource.avid"
        loading="lazy"
        class="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
      />
      <div
        class="absolute inset-0 flex items-center justify-center bg-black/40 opacity-0 transition-opacity duration-200 group-hover:opacity-100"
      >
        <span
          class="flex h-12 w-12 items-center justify-center rounded-full bg-[var(--accent-primary)] text-white shadow-lg"
        >
          <svg class="ml-0.5 h-5 w-5" fill="currentColor" viewBox="0 0 24 24" aria-hidden="true">
            <path d="M8 5v14l11-7z" />
          </svg>
        </span>
      </div>
      <span
        v-if="progressLabel"
        class="absolute bottom-2.5 right-2 rounded-md bg-black/70 px-1.5 py-0.5 text-xs font-medium tabular-nums text-white"
      >
        {{ progressLabel }}
      </span>
      <div v-if="progressPercent != null" class="absolute inset-x-0 bottom-0 h-1 bg-white/20">
        <div class="h-full bg-[var(--accent-primary)]" :style="{ width: `${progressPercent}%` }" />
      </div>
    </div>
    <div class="flex flex-col gap-1 p-3">
      <div class="flex items-center justify-between gap-2 text-xs">
        <span class="font-semibold tracking-wide text-[var(--accent-primary)]">{{
          resource.avid
        }}</span>
        <span v-if="lastWatchedLabel" class="flex items-center gap-1 text-[var(--text-muted)]">
          <svg class="h-3.5 w-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <circle cx="12" cy="12" r="9" stroke-width="2" />
            <path stroke-linecap="round" stroke-width="2" d="M12 7v5l3 2" />
          </svg>
          {{ lastWatchedLabel }}
        </span>
      </div>
      <p class="line-clamp-1 text-sm text-[var(--text-primary)]" :title="title">{{ title }}</p>
    </div>
  </RouterLink>
</template>

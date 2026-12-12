<script setup>
import { computed, ref, watch } from 'vue'
import { RouterLink } from 'vue-router'
import { resourceApi } from '../api'
import LoadingSpinner from './LoadingSpinner.vue'
import { usePlaybackQueueStore } from '../stores/playbackQueue.js'
import { useSettingsStore } from '../stores/settings.js'
import { useToastStore } from '../stores/toast.js'
import {
  filterNonEmptyRelatedSections,
  pickRelatedWorkTitle,
  relatedWorkToQueuePayload,
} from '../lib/related-recommendations.js'

const props = defineProps({
  avid: {
    type: String,
    required: true,
  },
  revision: {
    type: Number,
    default: 0,
  },
})

const playbackQueue = usePlaybackQueueStore()
const settingsStore = useSettingsStore()
const toastStore = useToastStore()

const loading = ref(false)
const error = ref('')
const sections = ref([])

const visibleSections = computed(() => filterNonEmptyRelatedSections(sections.value))
const hasContent = computed(() => visibleSections.value.length > 0)

function coverUrlFor(avid) {
  return resourceApi.getCoverUrl(avid, 'medium')
}

function titleFor(item) {
  return pickRelatedWorkTitle(item, settingsStore.displayTitle)
}

async function loadRelated() {
  const avid = String(props.avid || '').trim()
  if (!avid) {
    sections.value = []
    return
  }
  loading.value = true
  error.value = ''
  try {
    const response = await resourceApi.getRelated(avid, { limit: 12 })
    sections.value = response.data?.sections || []
  } catch (err) {
    error.value = err?.message || '無法載入相關作品'
    sections.value = []
  } finally {
    loading.value = false
  }
}

function enqueueItem(item) {
  const added = playbackQueue.enqueue(relatedWorkToQueuePayload(item))
  if (added) toastStore.success(`已加入播放佇列：${item.avid}`)
}

function enqueueSection(section) {
  const payloads = (section.items || []).map((item) => relatedWorkToQueuePayload(item))
  const added = playbackQueue.enqueue(payloads)
  if (added > 0) {
    toastStore.success(`已將 ${added} 部加入播放佇列（${section.title}）`)
  } else {
    toastStore.info('沒有可加入的項目')
  }
}

watch(
  () => [props.avid, props.revision],
  () => {
    loadRelated()
  },
  { immediate: true }
)
</script>

<template>
  <section
    v-if="loading || error || hasContent"
    class="related-works rounded-2xl p-4 sm:p-6"
    style="background: var(--bg-overlay); border: 1px solid var(--border-color)"
  >
    <div class="mb-6 flex flex-wrap items-center justify-between gap-3">
      <div class="flex items-center gap-3">
        <span
          class="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-accent-primary/10 text-accent-primary"
        >
          <svg class="h-5 w-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path
              stroke-linecap="round"
              stroke-linejoin="round"
              stroke-width="2"
              d="M15 10l4.55-2.28A1 1 0 0121 8.62v6.76a1 1 0 01-1.45.9L15 14M5 6h8a2 2 0 012 2v8a2 2 0 01-2 2H5a2 2 0 01-2-2V8a2 2 0 012-2z"
            />
          </svg>
        </span>
        <div>
          <h2 class="m-0 text-lg font-semibold text-text-primary">相關作品</h2>
          <p class="m-0 mt-1 text-sm text-text-muted">
            同系列、演員、發行商與相似類別，可快速加入播放佇列
          </p>
        </div>
      </div>
    </div>

    <div v-if="loading" class="flex justify-center py-8">
      <LoadingSpinner />
    </div>
    <p v-else-if="error" class="text-sm text-accent-danger">{{ error }}</p>
    <div v-else-if="hasContent" class="flex flex-col gap-5">
      <section v-for="section in visibleSections" :key="section.id" class="related-section">
        <div class="related-section-heading">
          <div class="flex min-w-0 items-center gap-2.5">
            <span class="h-5 w-1 shrink-0 rounded-full bg-accent-primary"></span>
            <h3 class="m-0 truncate text-base font-semibold text-text-primary">
              {{ section.title }}
            </h3>
            <span class="related-count">{{ section.items.length }} 部</span>
          </div>
          <button
            type="button"
            class="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-accent-primary/30 bg-accent-primary/10 px-3 py-1.5 text-xs font-medium text-text-primary transition-colors duration-200 hover:bg-accent-primary/20"
            @click="enqueueSection(section)"
          >
            <svg class="h-3.5 w-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path
                stroke-linecap="round"
                stroke-linejoin="round"
                stroke-width="2"
                d="M12 4v16m8-8H4"
              />
            </svg>
            整區加入佇列
          </button>
        </div>
        <div class="related-scroll">
          <article
            v-for="item in section.items"
            :key="`${section.id}-${item.avid}`"
            class="related-card group"
          >
            <RouterLink
              :to="{ name: 'ResourceDetail', params: { avid: item.avid } }"
              class="block h-full w-full"
              :aria-label="`查看 ${titleFor(item)}`"
            >
              <img
                :src="coverUrlFor(item.avid)"
                :alt="titleFor(item)"
                class="h-full w-full object-contain transition-transform duration-300 group-hover:scale-[1.03]"
                loading="lazy"
              />
            </RouterLink>
            <div class="related-card-overlay">
              <RouterLink
                :to="{ name: 'ResourceDetail', params: { avid: item.avid } }"
                class="group/title"
              >
                <p
                  class="m-0 line-clamp-2 text-sm font-semibold leading-5 text-text-primary transition-colors duration-200 group-hover/title:text-accent-primary"
                >
                  {{ titleFor(item) }}
                </p>
              </RouterLink>
              <div class="mt-1.5 flex items-center gap-2">
                <span class="text-[11px] uppercase tracking-wide text-text-secondary">
                  {{ item.avid }}
                </span>
                <span
                  v-if="item.has_video"
                  class="rounded-md bg-accent-success/15 px-1.5 py-0.5 text-[10px] font-medium text-accent-success"
                >
                  已下載
                </span>
              </div>
              <button
                type="button"
                class="mt-3 inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-white/10 bg-bg-secondary px-3 py-2 text-xs font-medium text-text-primary transition-colors duration-200 hover:border-accent-primary/50 hover:bg-accent-primary/15"
                @click="enqueueItem(item)"
              >
                <svg class="h-3.5 w-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path
                    stroke-linecap="round"
                    stroke-linejoin="round"
                    stroke-width="2"
                    d="M12 4v16m8-8H4"
                  />
                </svg>
                加入佇列
              </button>
            </div>
          </article>
        </div>
      </section>
    </div>
  </section>
</template>

<style scoped>
.related-works {
  overflow: hidden;
}

.related-section {
  min-width: 0;
  padding: 1rem;
  border: 1px solid var(--border-color);
  border-radius: 14px;
  background: var(--bg-primary);
}

.related-section-heading {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 0.75rem;
  margin-bottom: 1rem;
}

.related-count {
  flex-shrink: 0;
  padding: 0.15rem 0.5rem;
  border-radius: 999px;
  background: var(--bg-secondary);
  color: var(--text-muted);
  font-size: 0.7rem;
  font-weight: 600;
}

.related-scroll {
  display: flex;
  gap: 1rem;
  max-width: 100%;
  padding-bottom: 0.75rem;
  overflow-x: auto;
  scroll-padding-inline: 0.25rem;
  scroll-snap-type: x proximity;
  scrollbar-width: thin;
  scrollbar-color: var(--text-muted) transparent;
}

.related-scroll::-webkit-scrollbar {
  height: 0.375rem;
}

.related-scroll::-webkit-scrollbar-track {
  background: transparent;
}

.related-scroll::-webkit-scrollbar-thumb {
  border-radius: 999px;
  background: var(--text-muted);
}

.related-card {
  position: relative;
  width: clamp(14rem, 24vw, 17rem);
  aspect-ratio: 16 / 9;
  flex: 0 0 auto;
  overflow: hidden;
  scroll-snap-align: start;
  border: 1px solid var(--border-color);
  border-radius: 14px;
  background: var(--bg-secondary);
  box-shadow: var(--shadow-sm);
  transition:
    border-color 0.2s ease,
    box-shadow 0.2s ease,
    transform 0.2s ease;
}

.related-card-overlay {
  position: absolute;
  inset: 0;
  display: flex;
  flex-direction: column;
  justify-content: flex-end;
  padding: 1rem;
  background: linear-gradient(
    to top,
    var(--bg-primary) 0%,
    color-mix(in srgb, var(--bg-primary) 92%, transparent) 58%,
    transparent 100%
  );
  opacity: 0;
  pointer-events: none;
  transform: translateY(0.5rem);
  transition:
    opacity 0.2s ease,
    transform 0.2s ease;
}

.related-card:hover .related-card-overlay,
.related-card:focus-within .related-card-overlay {
  opacity: 1;
  pointer-events: auto;
  transform: translateY(0);
}

.related-card:hover {
  border-color: color-mix(in srgb, var(--accent-primary) 45%, transparent);
  box-shadow: var(--shadow-md);
  transform: translateY(-2px);
}

@media (max-width: 640px) {
  .related-section {
    padding: 0.875rem;
  }

  .related-card {
    width: 14rem;
  }
}
</style>

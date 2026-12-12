<script setup>
import { nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { RouterLink } from 'vue-router'
import SlidingGlassGroup from '../SlidingGlassGroup.vue'

const props = defineProps({
  title: {
    type: String,
    required: true,
  },
  subtitle: {
    type: String,
    default: '',
  },
  /** @type {import('vue').PropType<Array<{ id: string, label: string }>>} */
  tabs: {
    type: Array,
    default: () => [],
  },
  activeTab: {
    type: String,
    default: '',
  },
  viewAllTo: {
    type: [String, Object],
    default: null,
  },
  loading: {
    type: Boolean,
    default: false,
  },
  empty: {
    type: Boolean,
    default: false,
  },
  emptyText: {
    type: String,
    default: '目前沒有內容',
  },
  skeletonCount: {
    type: Number,
    default: 6,
  },
  skeletonClass: {
    type: String,
    default: 'w-40 sm:w-44 aspect-[2/3]',
  },
})

const emit = defineEmits(['update:activeTab'])

const trackRef = ref(null)
const canScrollLeft = ref(false)
const canScrollRight = ref(false)
let resizeObserver = null

function updateScrollState() {
  const el = trackRef.value
  if (!el) return
  canScrollLeft.value = el.scrollLeft > 4
  canScrollRight.value = el.scrollLeft + el.clientWidth < el.scrollWidth - 4
}

function scrollByPage(direction) {
  const el = trackRef.value
  if (!el) return
  el.scrollBy({ left: direction * el.clientWidth * 0.85, behavior: 'smooth' })
}

watch(
  () => [props.loading, props.empty, props.activeTab],
  async () => {
    await nextTick()
    if (trackRef.value) trackRef.value.scrollLeft = 0
    updateScrollState()
  }
)

onMounted(() => {
  updateScrollState()
  if (typeof ResizeObserver !== 'undefined' && trackRef.value) {
    resizeObserver = new ResizeObserver(updateScrollState)
    resizeObserver.observe(trackRef.value)
  }
})

onBeforeUnmount(() => {
  resizeObserver?.disconnect()
})
</script>

<template>
  <section class="flex flex-col gap-4">
    <header class="flex flex-wrap items-end justify-between gap-3">
      <div class="flex flex-wrap items-center gap-4">
        <div>
          <h2 class="text-xl font-semibold tracking-wide text-[var(--text-primary)]">
            {{ title }}
          </h2>
          <p v-if="subtitle" class="mt-1 text-sm text-[var(--text-muted)]">{{ subtitle }}</p>
        </div>
        <SlidingGlassGroup
          v-if="tabs.length"
          mode="active"
          active-selector="[data-glass-active]"
          :trigger="activeTab"
          class="flex items-center gap-1 rounded-lg border border-[var(--border-white-10)] bg-[var(--bg-white-5)] p-1"
          role="tablist"
        >
          <button
            v-for="tab in tabs"
            :key="tab.id"
            type="button"
            role="tab"
            :aria-selected="activeTab === tab.id"
            class="rounded-md px-3 py-1 text-sm font-medium transition-colors duration-200"
            :class="
              activeTab === tab.id
                ? 'text-[var(--accent-primary)]'
                : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
            "
            :data-glass-active="activeTab === tab.id ? '' : undefined"
            @click="emit('update:activeTab', tab.id)"
          >
            {{ tab.label }}
          </button>
        </SlidingGlassGroup>
      </div>

      <div class="flex items-center gap-2">
        <button
          type="button"
          class="flex h-8 w-8 items-center justify-center rounded-lg border border-[var(--border-white-10)] bg-[var(--bg-white-5)] text-[var(--text-secondary)] transition-colors duration-200 hover:bg-[var(--bg-white-10)] hover:text-[var(--text-primary)] disabled:cursor-not-allowed disabled:opacity-40"
          :disabled="!canScrollLeft"
          aria-label="向左捲動"
          @click="scrollByPage(-1)"
        >
          <svg class="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path
              stroke-linecap="round"
              stroke-linejoin="round"
              stroke-width="2"
              d="M15 19l-7-7 7-7"
            />
          </svg>
        </button>
        <button
          type="button"
          class="flex h-8 w-8 items-center justify-center rounded-lg border border-[var(--border-white-10)] bg-[var(--bg-white-5)] text-[var(--text-secondary)] transition-colors duration-200 hover:bg-[var(--bg-white-10)] hover:text-[var(--text-primary)] disabled:cursor-not-allowed disabled:opacity-40"
          :disabled="!canScrollRight"
          aria-label="向右捲動"
          @click="scrollByPage(1)"
        >
          <svg class="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path
              stroke-linecap="round"
              stroke-linejoin="round"
              stroke-width="2"
              d="M9 5l7 7-7 7"
            />
          </svg>
        </button>
        <RouterLink
          v-if="viewAllTo"
          :to="viewAllTo"
          class="ml-1 inline-flex items-center gap-1 rounded-lg px-3 py-1.5 text-sm font-medium text-[var(--text-secondary)] no-underline transition-colors duration-200 hover:bg-[var(--bg-white-5)] hover:text-[var(--text-primary)]"
        >
          查看全部
          <svg class="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path
              stroke-linecap="round"
              stroke-linejoin="round"
              stroke-width="2"
              d="M9 5l7 7-7 7"
            />
          </svg>
        </RouterLink>
      </div>
    </header>

    <div
      ref="trackRef"
      class="home-shelf-track -mx-1 flex snap-x gap-4 overflow-x-auto px-1 pb-2"
      @scroll.passive="updateScrollState"
    >
      <template v-if="loading">
        <div
          v-for="n in skeletonCount"
          :key="n"
          class="shrink-0 animate-pulse rounded-xl border border-[var(--border-white-5)] bg-[var(--bg-white-5)]"
          :class="skeletonClass"
        />
      </template>
      <div
        v-else-if="empty"
        class="flex w-full items-center justify-center rounded-xl border border-dashed border-[var(--border-white-10)] py-10 text-sm text-[var(--text-muted)]"
      >
        {{ emptyText }}
      </div>
      <slot v-else />
    </div>
  </section>
</template>

<style scoped>
.home-shelf-track {
  scrollbar-width: none;
}

.home-shelf-track::-webkit-scrollbar {
  display: none;
}
</style>

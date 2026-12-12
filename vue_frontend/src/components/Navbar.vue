<script setup>
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import { RouterLink, useRoute, useRouter } from 'vue-router'
import { useSessionStore } from '../stores/session.js'
import { useToastStore } from '../stores/toast.js'
import { usePlaybackQueueStore } from '../stores/playbackQueue.js'
import { useWebSocketStore } from '../stores/websocket.js'

const route = useRoute()
const router = useRouter()
const sessionStore = useSessionStore()
const toastStore = useToastStore()
const playbackQueue = usePlaybackQueueStore()
const wsStore = useWebSocketStore()

const mobileOpen = ref(false)
const libraryMode = ref('resources') // 'resources' | 'x' | 'photos'

const LIBRARY_MODES = [
  {
    id: 'resources',
    label: '資源庫',
    defaultPath: '/resources',
    items: [
      { path: '/resources', label: '全部資源', exact: true, icon: 'grid' },
      { path: '/resources/actors', label: '按演員', matchPrefix: ['/resources/actors', '/actors/'], icon: 'users' },
      { path: '/resources/genres', label: '按類別', matchPrefix: ['/resources/genres', '/genres/'], icon: 'tag' },
      { path: '/resources/publishers', label: '按發行商', matchPrefix: ['/resources/publishers', '/publishers/'], icon: 'building' },
      { path: '/resources/series', label: '按系列', matchPrefix: ['/resources/series', '/series/'], icon: 'layers' },
      { path: '/resources/collections', label: '收藏清單', matchPrefix: ['/resources/collections', '/collections/'], icon: 'list' },
    ],
  },
  {
    id: 'x',
    label: 'X 影片',
    defaultPath: '/x',
    items: [
      { path: '/x', label: '全部 X 影片', exact: true, icon: 'video' },
      { path: '/x/creators', label: '按創作者', matchPrefix: ['/x/creators'], icon: 'users' },
      { path: '/x/tags', label: '按標籤', matchPrefix: ['/x/tags'], icon: 'tag' },
    ],
  },
  {
    id: 'photos',
    label: '照片庫',
    defaultPath: '/photos',
    items: [
      { path: '/photos', label: '全部照片', exact: true, icon: 'grid' },
      { path: '/photos/favorites', label: '收藏照片', exact: true, icon: 'list' },
      { path: '/photos/albums', label: '相簿', exact: true, icon: 'layers' },
      { path: '/photos/recent', label: '最近檢視', exact: true, icon: 'clock' },
    ],
  },
]

const activeLibraryGroup = computed(
  () => LIBRARY_MODES.find((m) => m.id === libraryMode.value) || LIBRARY_MODES[0]
)

const activeDownloadCount = computed(
  () => (wsStore.activeCount || 0) + (wsStore.pendingCount || 0)
)

watch(
  () => route.path,
  (path) => {
    mobileOpen.value = false
    if (path.startsWith('/photos')) {
      libraryMode.value = 'photos'
    } else if (path.startsWith('/x')) {
      libraryMode.value = 'x'
    } else if (
      path.startsWith('/resources') ||
      path.startsWith('/actors/') ||
      path.startsWith('/genres/') ||
      path.startsWith('/publishers/') ||
      path.startsWith('/series/') ||
      path.startsWith('/collections/')
    ) {
      libraryMode.value = 'resources'
    }
  },
  { immediate: true }
)

function cycleLibraryMode() {
  const idx = LIBRARY_MODES.findIndex((m) => m.id === libraryMode.value)
  const next = LIBRARY_MODES[(idx + 1) % LIBRARY_MODES.length]
  libraryMode.value = next.id
  router.push(next.defaultPath)
}

function isSubItemActive(item) {
  if (item.exact) return route.path === item.path
  if (item.matchPrefix) {
    return item.matchPrefix.some((prefix) => route.path.startsWith(prefix))
  }
  return route.path === item.path
}

function isRouteActive(path) {
  if (path === '/') return route.path === '/'
  return route.path === path || route.path.startsWith(`${path}/`)
}

function openQueueTheater() {
  mobileOpen.value = false
  if (!playbackQueue.hasItems) {
    toastStore.info('播放佇列目前沒有影片，可先從資源卡片或詳情加入佇列')
    return
  }
  playbackQueue.openTheater()
}

function openRandomTheater() {
  mobileOpen.value = false
  playbackQueue.openRandomPlay()
}

async function handleLogout() {
  try {
    await sessionStore.signOut()
  } catch {
    toastStore.error('退出失敗，請重試')
  }
}

function handleKeydown(event) {
  if (event.key === 'Escape' && mobileOpen.value) {
    mobileOpen.value = false
  }
}

onMounted(() => {
  document.addEventListener('keydown', handleKeydown)
})

onUnmounted(() => {
  document.removeEventListener('keydown', handleKeydown)
})
</script>

<template>
  <!-- Mobile top bar -->
  <header class="mobile-topbar">
    <RouterLink to="/" class="sidebar-logo">
      <img src="/brand-mark.png" alt="NASSAV" class="w-7 h-7 object-contain shrink-0" />
      <span class="sidebar-brand-text">NASSAV</span>
    </RouterLink>
    <button
      type="button"
      class="mobile-menu-btn"
      :aria-expanded="mobileOpen"
      aria-label="切換導覽選單"
      @click="mobileOpen = !mobileOpen"
    >
      <svg v-if="!mobileOpen" class="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
        <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M4 6h16M4 12h16M4 18h16" />
      </svg>
      <svg v-else class="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
        <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M6 18L18 6M6 6l12 12" />
      </svg>
    </button>
  </header>

  <div v-if="mobileOpen" class="sidebar-backdrop" @click="mobileOpen = false" />

  <!-- Floating Glass Left Sidebar -->
  <aside class="sidebar glass-surface-strong" :class="{ open: mobileOpen }" aria-label="主導覽">
    <div class="sidebar-drag desktop-window-drag">
      <RouterLink to="/" class="sidebar-logo sidebar-logo-desktop">
        <img src="/brand-mark.png" alt="NASSAV" class="w-7 h-7 object-contain shrink-0" />
        <span class="sidebar-brand-text">NASSAV</span>
      </RouterLink>
    </div>

    <div class="sidebar-body">
      <RouterLink to="/" class="nav-item" :class="{ active: isRouteActive('/') }">
        <svg class="w-4 h-4 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path
            stroke-linecap="round"
            stroke-linejoin="round"
            stroke-width="1.8"
            d="M3 10.5L12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1v-9.5z"
          />
        </svg>
        <span>首頁</span>
      </RouterLink>

      <!-- 3-mode Library Switcher Header (Resources / X Videos / Photos) -->
      <div class="nav-section">
        <button
          type="button"
          class="nav-section-header"
          :title="`點選切換模式（資源庫 → X 影片 → 照片庫）`"
          @click="cycleLibraryMode"
        >
          <span class="flex items-center gap-2.5 min-w-0">
            <svg class="w-4 h-4 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path
                stroke-linecap="round"
                stroke-linejoin="round"
                stroke-width="1.8"
                d="M4 4h6v6H4V4zm10 0h6v6h-6V4zM4 14h6v6H4v-6zm10 0h6v6h-6v-6z"
              />
            </svg>
            <span class="truncate font-semibold">{{ activeLibraryGroup.label }}</span>
          </span>
          <span class="mode-pill" aria-hidden="true">切換</span>
        </button>

        <div class="nav-sub-list">
          <RouterLink
            v-for="item in activeLibraryGroup.items"
            :key="item.path"
            :to="item.path"
            class="nav-item nav-sub"
            :class="{ active: isSubItemActive(item) }"
          >
            <svg v-if="item.icon === 'grid'" class="w-4 h-4 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path stroke-linecap="round" stroke-linejoin="round" stroke-width="1.8" d="M4 4h6v6H4V4zm10 0h6v6h-6V4zM4 14h6v6H4v-6zm10 0h6v6h-6v-6z" />
            </svg>
            <svg v-else-if="item.icon === 'users'" class="w-4 h-4 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path stroke-linecap="round" stroke-linejoin="round" stroke-width="1.8" d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8z" />
            </svg>
            <svg v-else-if="item.icon === 'tag'" class="w-4 h-4 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path stroke-linecap="round" stroke-linejoin="round" stroke-width="1.8" d="M20.59 13.41l-7.17 7.17a2 2 0 0 1-2.83 0L2 12V2h10l8.59 8.59a2 2 0 0 1 0 2.82zM7 7h.01" />
            </svg>
            <svg v-else-if="item.icon === 'building'" class="w-4 h-4 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path stroke-linecap="round" stroke-linejoin="round" stroke-width="1.8" d="M3 21h18M5 21V7l8-4v18M19 21V11l-6-4M9 9v.01M9 12v.01M9 15v.01" />
            </svg>
            <svg v-else-if="item.icon === 'layers'" class="w-4 h-4 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path stroke-linecap="round" stroke-linejoin="round" stroke-width="1.8" d="M12 2L2 7l10 5 10-5-10-5zM2 17l10 5 10-5M2 12l10 5 10-5" />
            </svg>
            <svg v-else-if="item.icon === 'list'" class="w-4 h-4 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path stroke-linecap="round" stroke-linejoin="round" stroke-width="1.8" d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01" />
            </svg>
            <svg v-else-if="item.icon === 'video'" class="w-4 h-4 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path stroke-linecap="round" stroke-linejoin="round" stroke-width="1.8" d="M15 10l4.553-2.276A1 1 0 0 1 21 8.618v6.764a1 1 0 0 1-1.447.894L15 14M5 18h8a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2z" />
            </svg>
            <svg v-else class="w-4 h-4 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path stroke-linecap="round" stroke-linejoin="round" stroke-width="1.8" d="M12 8v4l3 3m6-3a9 9 0 1 1-18 0 9 9 0 0 1 18 0z" />
            </svg>
            <span class="truncate">{{ item.label }}</span>
          </RouterLink>
        </div>
      </div>

      <div class="nav-divider" />

      <RouterLink to="/wall" class="nav-item" :class="{ active: isRouteActive('/wall') }">
        <svg class="w-4 h-4 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path stroke-linecap="round" stroke-linejoin="round" stroke-width="1.8" d="M4 5a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v6a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V5zm10 0a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v3a1 1 0 0 1-1 1h-4a1 1 0 0 1-1-1V5zM4 16a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v3a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1v-3zm10-3a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v6a1 1 0 0 1-1 1h-4a1 1 0 0 1-1-1v-6z" />
        </svg>
        <span>播放牆</span>
      </RouterLink>

      <RouterLink to="/add" class="nav-item" :class="{ active: isRouteActive('/add') }">
        <svg class="w-4 h-4 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path stroke-linecap="round" stroke-linejoin="round" stroke-width="1.8" d="M12 9v6m3-3H9m12 0a9 9 0 1 1-18 0 9 9 0 0 1 18 0z" />
        </svg>
        <span>新增資源</span>
      </RouterLink>

      <RouterLink to="/downloads" class="nav-item" :class="{ active: isRouteActive('/downloads') }">
        <svg class="w-4 h-4 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path stroke-linecap="round" stroke-linejoin="round" stroke-width="1.8" d="M4 16v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2M7 10l5 5 5-5M12 15V3" />
        </svg>
        <span class="flex-1">下載管理</span>
        <span v-if="activeDownloadCount > 0" class="nav-badge">{{ activeDownloadCount }}</span>
      </RouterLink>

      <button type="button" class="nav-item" @click="openQueueTheater">
        <svg class="w-4 h-4 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path stroke-linecap="round" stroke-linejoin="round" stroke-width="1.8" d="M4 6h16M4 10h16M4 14h10m-10 4h6m6-4l5 3-5 3v-6z" />
        </svg>
        <span class="flex-1 text-left">播放佇列</span>
        <span v-if="playbackQueue.count > 0" class="nav-badge">{{ playbackQueue.count }}</span>
      </button>

      <button type="button" class="nav-item" @click="openRandomTheater">
        <svg class="w-4 h-4 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path stroke-linecap="round" stroke-linejoin="round" stroke-width="1.8" d="M16 3h5v5M4 20L21 3M21 16v5h-5M15 15l6 6M4 4l5 5" />
        </svg>
        <span>隨機播放</span>
      </button>

      <RouterLink
        to="/recommendations"
        class="nav-item"
        :class="{ active: isRouteActive('/recommendations') }"
      >
        <svg class="w-4 h-4 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path stroke-linecap="round" stroke-linejoin="round" stroke-width="1.8" d="M11.049 2.927c.3-.921 1.603-.921 1.902 0l1.519 4.674a1 1 0 0 0 .95.69h4.915c.969 0 1.371 1.24.588 1.81l-3.976 2.888a1 1 0 0 0-.363 1.118l1.518 4.674c.3.922-.755 1.688-1.538 1.118l-3.976-2.888a1 1 0 0 0-1.176 0l-3.976 2.888c-.783.57-1.838-.197-1.538-1.118l1.518-4.674a1 1 0 0 0-.363-1.118l-3.976-2.888c-.784-.57-.38-1.81.588-1.81h4.914a1 1 0 0 0 .951-.69l1.519-4.674z" />
        </svg>
        <span>推薦</span>
      </RouterLink>

      <RouterLink to="/insights" class="nav-item" :class="{ active: isRouteActive('/insights') }">
        <svg class="w-4 h-4 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path stroke-linecap="round" stroke-linejoin="round" stroke-width="1.8" d="M9 19v-6a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v6a2 2 0 0 0 2 2h2a2 2 0 0 0 2-2zm0 0V9a2 2 0 0 1 2-2h2a2 2 0 0 1 2 2v10m-6 0a2 2 0 0 0 2 2h2a2 2 0 0 0 2-2m0 0V5a2 2 0 0 1 2-2h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-2a2 2 0 0 1-2-2z" />
        </svg>
        <span>觀看洞察</span>
      </RouterLink>
    </div>

    <div class="sidebar-footer">
      <RouterLink to="/settings" class="nav-item" :class="{ active: isRouteActive('/settings') }">
        <svg class="w-4 h-4 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path stroke-linecap="round" stroke-linejoin="round" stroke-width="1.8" d="M10.325 4.317c.426-1.756 2.924-1.756 3.35 0a1.724 1.724 0 0 0 2.573 1.066c1.543-.94 3.31.826 2.37 2.37a1.724 1.724 0 0 0 1.065 2.572c1.756.426 1.756 2.924 0 3.35a1.724 1.724 0 0 0-1.066 2.573c.94 1.543-.826 3.31-2.37 2.37a1.724 1.724 0 0 0-2.572 1.065c-.426 1.756-2.924 1.756-3.35 0a1.724 1.724 0 0 0-2.573-1.066c-1.543.94-3.31-.826-2.37-2.37a1.724 1.724 0 0 0-1.065-2.572c-1.756-.426-1.756-2.924 0-3.35a1.724 1.724 0 0 0 1.066-2.573c-.94-1.543.826-3.31 2.37-2.37.996.608 2.296.07 2.572-1.065z" />
          <path stroke-linecap="round" stroke-linejoin="round" stroke-width="1.8" d="M15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0z" />
        </svg>
        <span>設定</span>
      </RouterLink>

      <button type="button" class="nav-item nav-logout" @click="handleLogout">
        <svg class="w-4 h-4 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path stroke-linecap="round" stroke-linejoin="round" stroke-width="1.8" d="M17 16l4-4m0 0l-4-4m4 4H7m6 4v1a3 3 0 0 1-3 3H6a3 3 0 0 1-3-3V7a3 3 0 0 1 3-3h4a3 3 0 0 1 3 3v1" />
        </svg>
        <span>退出</span>
      </button>
    </div>
  </aside>
</template>

<style scoped>
.mobile-topbar {
  display: none;
}

.sidebar-backdrop {
  display: none;
}

.sidebar {
  position: fixed;
  top: 0.75rem;
  left: 0.75rem;
  bottom: 0.75rem;
  width: 216px;
  z-index: 90;
  display: flex;
  flex-direction: column;
  padding: 0.85rem 0.65rem;
  border-radius: var(--radius-xl);
  overflow: hidden;
}

.sidebar-logo {
  display: flex;
  align-items: center;
  gap: 0.6rem;
  padding: 0.35rem 0.6rem 0.85rem;
  text-decoration: none;
  color: var(--text-primary);
  font-weight: 700;
  font-size: 1.05rem;
  letter-spacing: 0.04em;
  flex-shrink: 0;
}

.sidebar-body {
  flex: 1 1 auto;
  min-height: 0;
  overflow-y: auto;
  display: flex;
  flex-direction: column;
  gap: 0.2rem;
  padding-right: 0.15rem;
}

.sidebar-footer {
  flex-shrink: 0;
  margin-top: 0.5rem;
  padding-top: 0.5rem;
  border-top: 1px solid var(--border-color);
  display: flex;
  flex-direction: column;
  gap: 0.15rem;
}

.nav-section {
  display: flex;
  flex-direction: column;
  gap: 0.15rem;
  margin-top: 0.25rem;
}

.nav-section-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  width: 100%;
  padding: 0.5rem 0.65rem;
  border-radius: var(--radius-md);
  border: none;
  background: transparent;
  color: var(--text-primary);
  font-size: 0.88rem;
  cursor: pointer;
  transition: background var(--duration-fast) var(--ease-standard);
}

.nav-section-header:hover {
  background: var(--bg-white-5);
}

.mode-pill {
  font-size: 0.68rem;
  padding: 0.1rem 0.42rem;
  border-radius: 999px;
  background: var(--bg-white-10);
  color: var(--text-muted);
}

.nav-sub-list {
  display: flex;
  flex-direction: column;
  gap: 0.12rem;
  padding-left: 0.45rem;
}

.nav-divider {
  height: 1px;
  background: var(--border-color);
  margin: 0.4rem 0.35rem;
}

.nav-item {
  display: flex;
  align-items: center;
  gap: 0.65rem;
  width: 100%;
  padding: 0.52rem 0.7rem;
  border-radius: var(--radius-md);
  border: 1px solid transparent;
  background: transparent;
  color: var(--text-secondary);
  font-size: 0.88rem;
  font-weight: 500;
  text-decoration: none;
  cursor: pointer;
  transition:
    background var(--duration-fast) var(--ease-standard),
    color var(--duration-fast) var(--ease-standard),
    border-color var(--duration-fast) var(--ease-standard);
}

.nav-sub {
  font-size: 0.84rem;
  padding: 0.44rem 0.65rem;
}

.nav-item:hover {
  background: var(--bg-white-5);
  color: var(--text-primary);
}

.nav-item.active {
  background: rgba(255, 107, 107, 0.12);
  border-color: rgba(255, 107, 107, 0.25);
  color: var(--accent-primary);
  font-weight: 600;
}

.nav-badge {
  font-size: 0.72rem;
  font-weight: 600;
  padding: 0.08rem 0.42rem;
  border-radius: 999px;
  background: var(--accent-primary);
  color: var(--text-primary);
}

.nav-logout:hover {
  color: var(--accent-danger, var(--accent-primary));
}

@media (max-width: 900px) {
  .mobile-topbar {
    position: fixed;
    top: 0;
    left: 0;
    right: 0;
    height: 3.5rem;
    padding: 0 1rem;
    z-index: 100;
    display: flex;
    align-items: center;
    justify-content: space-between;
    background: var(--bg-secondary);
    border-bottom: 1px solid var(--border-color);
  }

  .mobile-topbar .sidebar-logo {
    padding: 0;
  }

  .mobile-menu-btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 2.25rem;
    height: 2.25rem;
    border-radius: var(--radius-md);
    border: 1px solid var(--border-color);
    background: transparent;
    color: var(--text-primary);
    cursor: pointer;
  }

  .sidebar-logo-desktop {
    display: none;
  }

  .sidebar {
    top: 3.5rem;
    left: 0;
    right: 0;
    bottom: auto;
    width: auto;
    max-height: calc(100dvh - 3.5rem);
    border-radius: 0 0 var(--radius-xl) var(--radius-xl);
    transform: translate3d(0, calc(-100% - 6rem), 0);
    pointer-events: none;
    visibility: hidden;
    transition:
      transform var(--spring-pane-ms) var(--spring-pane),
      visibility 0s linear var(--spring-pane-ms);
  }

  .sidebar.open {
    transform: translateZ(0);
    pointer-events: auto;
    visibility: visible;
    transition:
      transform var(--spring-pane-ms) var(--spring-pane),
      visibility 0s linear 0s;
  }

  .sidebar-backdrop {
    position: fixed;
    inset: 3.5rem 0 0 0;
    z-index: 88;
    display: block;
    background: rgba(0, 0, 0, 0.45);
  }
}
</style>

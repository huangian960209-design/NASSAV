<script setup>
import { onMounted, onUnmounted, watch } from 'vue'
import { RouterView } from 'vue-router'
import Navbar from './components/Navbar.vue'
import LoginView from './views/LoginView.vue'
import Toast from './components/Toast.vue'
import PwaStatus from './components/PwaStatus.vue'
import SimpleTheaterMode from './components/theater/SimpleTheaterMode.vue'
import QuadTheaterMode from './components/theater/QuadTheaterMode.vue'
import { useWebSocketStore } from './stores/websocket.js'
import { useSettingsStore } from './stores/settings.js'
import { useResourceStore } from './stores/resource.js'
import { useSessionStore } from './stores/session.js'
import { usePlaybackQueueStore } from './stores/playbackQueue.js'
import { useDesktopWindowStore } from './stores/desktopWindow.js'
import { useInsightsConnection } from './composables/useInsightsConnection.js'
import { BRAND } from './config/brand.js'

const wsStore = useWebSocketStore()
const settingsStore = useSettingsStore()
const resourceStore = useResourceStore()
const sessionStore = useSessionStore()
const playbackQueueStore = usePlaybackQueueStore()
const desktopWindowStore = useDesktopWindowStore()
useInsightsConnection(sessionStore)

function refreshVisibleJobs() {
  if (sessionStore.status === 'authenticated' && document.visibilityState === 'visible') {
    resourceStore.refreshPendingScrapeJobs()
  }
}

onMounted(() => {
  document.addEventListener('visibilitychange', refreshVisibleJobs)
  window.addEventListener('nassav:reconnected', refreshVisibleJobs)
  desktopWindowStore.initialize?.()
  playbackQueueStore.restore()
  sessionStore.initialize()
})

watch(
  () => sessionStore.status,
  (status) => {
    if (status === 'authenticated') {
      wsStore.connect()
      settingsStore.loadSettings()
      resourceStore.restoreScrapeJobs()
    } else {
      wsStore.disconnect()
      resourceStore.stopScrapeTracking()
    }
  }
)

onUnmounted(() => {
  document.removeEventListener('visibilitychange', refreshVisibleJobs)
  window.removeEventListener('nassav:reconnected', refreshVisibleJobs)
  resourceStore.stopScrapeTracking()
  wsStore.disconnect()
})

watch(
  () => settingsStore.fontFamily,
  (newFont) => {
    if (newFont) {
      document.body.style.fontFamily = `'${newFont}', 'Mplus2', -apple-system, BlinkMacSystemFont, 'Segoe UI', 'Microsoft YaHei', 'PingFang SC', 'Hiragino Sans GB', Roboto, 'Noto Sans CJK', sans-serif`
    }
  }
)

watch(
  () => settingsStore.colorMode,
  (newMode) => {
    if (newMode === 'light') {
      document.body.classList.remove('dark-mode')
      document.body.classList.add('light-mode')
    } else {
      document.body.classList.remove('light-mode')
      document.body.classList.add('dark-mode')
    }
  },
  { immediate: true }
)
</script>

<template>
  <div class="app">
    <PwaStatus />
    <div class="background-pattern" />
    <div
      v-if="sessionStore.status === 'checking'"
      class="flex min-h-screen items-center justify-center text-[var(--text-secondary)]"
      role="status"
    >
      <div class="flex flex-col items-center gap-3">
        <img :src="BRAND.assets.logo" :alt="BRAND.name" class="w-16 h-16 rounded-2xl object-contain" />
        <span class="text-primary font-semibold">{{ BRAND.name }}</span>
        <span>正在連線影片庫…</span>
      </div>
    </div>
    <LoginView v-else-if="sessionStore.status !== 'authenticated'" />
    <template v-else>
      <Navbar />
      <main class="main-content sidebar-main-content">
        <RouterView v-slot="{ Component }">
          <transition name="page" mode="out-in">
            <component :is="Component" />
          </transition>
        </RouterView>
      </main>
      <SimpleTheaterMode />
      <QuadTheaterMode />
      <Toast />
    </template>
  </div>
</template>

<style scoped>
.app {
  min-height: 100vh;
  position: relative;
}

.background-pattern {
  position: fixed;
  inset: 0;
  background:
    radial-gradient(ellipse at 18% 15%, rgba(124, 58, 237, 0.14) 0%, transparent 50%),
    radial-gradient(ellipse at 85% 82%, rgba(255, 107, 107, 0.1) 0%, transparent 52%),
    radial-gradient(ellipse at 50% 50%, rgba(78, 205, 196, 0.06) 0%, transparent 70%);
  pointer-events: none;
  z-index: 0;
}

.sidebar-main-content {
  position: relative;
  z-index: 1;
  margin-left: 236px;
  padding: 1.5rem 2rem 2.5rem;
  max-width: 1480px;
}

@media (max-width: 900px) {
  .sidebar-main-content {
    margin-left: 0;
    padding: calc(3.5rem + 1rem) 1rem 2rem;
  }
}

.page-enter-active,
.page-leave-active {
  transition:
    opacity var(--duration-normal) var(--ease-standard),
    transform var(--duration-normal) var(--ease-standard);
}

.page-enter-from {
  opacity: 0;
  transform: translateY(10px);
}

.page-leave-to {
  opacity: 0;
  transform: translateY(-10px);
}
</style>

<script setup>
import { computed, onMounted, onUnmounted, ref } from 'vue'
import ConfirmDialog from './ConfirmDialog.vue'
import { hasActivePlayback, isStandalone, registerPwa } from '../lib/pwa.js'
import { useSessionStore } from '../stores/session'

const session = useSessionStore()
const standalone = ref(false)
const offline = ref(false)
const checking = ref(false)
const updateAvailable = ref(false)
const installPrompt = ref(null)
const dismissed = ref(false)
const showHelp = ref(false)
const installError = ref('')
const ios =
  /iPad|iPhone|iPod/.test(navigator.userAgent) ||
  (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
const mobile = ios || /Android/.test(navigator.userAgent)
const secure = window.isSecureContext
const showInstall = computed(
  () => !standalone.value && !dismissed.value && (installPrompt.value || mobile)
)
let registration
let interval
let abort
let stopped = false
let displayMode

function onInstall(event) {
  event.preventDefault()
  installPrompt.value = event
  dismissed.value = false
}
function syncMode() {
  standalone.value = isStandalone()
  document.documentElement.toggleAttribute('data-standalone', standalone.value)
}
function installed() {
  installPrompt.value = null
  syncMode()
}
async function install() {
  if (!installPrompt.value) {
    showHelp.value = true
    return
  }
  const prompt = installPrompt.value
  installPrompt.value = null
  try {
    await prompt.prompt()
    await prompt.userChoice
  } catch {
    showHelp.value = true
  }
}
async function probe() {
  if (checking.value || document.visibilityState === 'hidden') return
  checking.value = true
  abort = new AbortController()
  const timeout = setTimeout(() => abort?.abort(), 6000)
  const wasOffline = offline.value
  try {
    const response = await fetch('/nassav/api/auth/session', {
      cache: 'no-store',
      credentials: 'same-origin',
      signal: abort.signal,
      headers: { Accept: 'application/json' },
    })
    const data = response.ok ? await response.json() : null
    offline.value = !response.ok || typeof data?.data?.authenticated !== 'boolean'
    if (wasOffline && !offline.value) {
      // Restore the session gate after an offline launch, without reloading any player.
      if (session.status !== 'authenticated') await session.initialize()
      window.dispatchEvent(new Event('nassav:reconnected'))
    }
  } catch {
    if (!stopped) offline.value = true
  } finally {
    clearTimeout(timeout)
    checking.value = false
  }
}
function lostConnection() {
  offline.value = true
}
function foreground() {
  if (document.visibilityState !== 'visible') return
  probe()
  registration?.update().catch(() => {})
}
function updateHelp() {
  installError.value = hasActivePlayback()
    ? '正在播放媒体。请先停止播放，再关闭所有 NASSAV 标签页和主画面 App，然后重新打开。'
    : '请关闭所有 NASSAV 标签页和主画面 App，再重新打开以使用新版。更新不会自动刷新播放器。'
}
onMounted(async () => {
  syncMode()
  displayMode = window.matchMedia('(display-mode: standalone)')
  displayMode.addEventListener('change', syncMode)
  window.addEventListener('beforeinstallprompt', onInstall)
  window.addEventListener('appinstalled', installed)
  window.addEventListener('online', probe)
  window.addEventListener('offline', lostConnection)
  document.addEventListener('visibilitychange', foreground)
  probe()
  interval = setInterval(foreground, 60000)
  if (import.meta.env.PROD) {
    try {
      registration = await registerPwa((waiting) => {
        updateAvailable.value = waiting
      })
    } catch {
      /* Unsupported or blocked service workers must not block the existing app. */
    }
  }
})
onUnmounted(() => {
  stopped = true
  abort?.abort()
  clearInterval(interval)
  displayMode?.removeEventListener('change', syncMode)
  window.removeEventListener('beforeinstallprompt', onInstall)
  window.removeEventListener('appinstalled', installed)
  window.removeEventListener('online', probe)
  window.removeEventListener('offline', lostConnection)
  document.removeEventListener('visibilitychange', foreground)
})
</script>

<template>
  <aside v-if="offline || updateAvailable || showInstall" class="pwa-status" aria-label="应用状态">
    <div v-if="offline" role="status">
      <p class="text-sm">
        无法连接影片库服务器。请检查电脑、网络及服务是否运行；影片需要在线连接。
      </p>
      <button class="pwa-button" :disabled="checking" @click="probe">
        {{ checking ? '连接中…' : '重新连接' }}
      </button>
    </div>
    <div v-else-if="updateAvailable" role="status">
      <p class="text-sm">新版已就绪，将在所有 NASSAV 窗口关闭后生效。</p>
      <button class="pwa-button" @click="updateHelp">更新方式</button>
      <p v-if="installError" class="mt-2 text-sm">{{ installError }}</p>
    </div>
    <div v-else-if="showInstall" class="flex items-center gap-3">
      <button class="pwa-button flex items-center gap-2" @click="install">
        <svg
          class="w-4 h-4"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          stroke-width="2"
          aria-hidden="true"
        >
          <path d="M12 3v12m-5-5 5 5 5-5M5 16v5h14v-5" />
        </svg>
        安装到主画面
      </button>
      <button class="pwa-button" aria-label="暂时隐藏安装提示" @click="dismissed = true">
        稍后
      </button>
    </div>
  </aside>
  <ConfirmDialog
    v-model:show="showHelp"
    title="安装 NASSAV"
    type="info"
    :message="
      !secure
        ? '当前是普通 HTTP 连接。手机请先使用可信任的私有 HTTPS 地址访问，才能使用完整的安装及离线提示功能。'
        : ios
          ? '在 Safari 打开本网站，点击分享，选择「加入主画面」，并开启「以网页 App 打开」（如有）。'
          : '请在 Chrome 或 Edge 菜单中选择「安装应用」或「添加到主屏幕」。如无此选项，请确认使用 HTTPS 并已访问网站一次。'
    "
    confirm-text="知道了"
    cancel-text="关闭"
  />
</template>

<style scoped>
.pwa-status {
  position: fixed;
  z-index: 900;
  bottom: calc(1rem + env(safe-area-inset-bottom, 0px));
  right: max(1rem, env(safe-area-inset-right, 0px));
  left: max(1rem, env(safe-area-inset-left, 0px));
  margin-left: auto;
  max-width: 26rem;
  padding: 1rem;
  color: var(--text-primary);
  background: var(--bg-secondary);
  border: 1px solid var(--border-color);
  border-radius: var(--radius-lg);
  box-shadow: var(--shadow-lg);
}
.pwa-button {
  color: var(--accent-primary);
  padding: 0.5rem 0.75rem;
  border-radius: var(--radius-md);
  transition: background var(--duration-normal);
}
.pwa-button:hover {
  background: var(--bg-white-5);
}
.pwa-button:disabled {
  opacity: 0.5;
}
</style>

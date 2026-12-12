<script setup>
import { computed, onMounted, ref } from 'vue'
import { storeToRefs } from 'pinia'
import ConfirmDialog from '../ConfirmDialog.vue'
import QrCodeDialog from '../QrCodeDialog.vue'
import {
  canRestartDesktopApp,
  fetchLanAccessState,
  restartDesktopApp,
  setLanAccess,
} from '../../lib/desktop-window.js'
import { useDesktopWindowStore } from '../../stores/desktopWindow.js'
import { useToastStore } from '../../stores/toast.js'

const desktopWindow = useDesktopWindowStore()
const toastStore = useToastStore()
const { borderless, fullscreen, busy } = storeToRefs(desktopWindow)

const lan = ref(null)
const lanBusy = ref(false)
const showRestartConfirm = ref(false)
const showQrCode = ref(false)
const selectedLanUrl = ref('')

const lanEnabled = computed(() => {
  if (!lan.value) return false
  return lan.value.saved ?? lan.value.active
})

onMounted(async () => {
  lan.value = await fetchLanAccessState()
})

async function toggleLanAccess() {
  if (!lan.value || lanBusy.value) return
  lanBusy.value = true
  try {
    lan.value = await setLanAccess(!lanEnabled.value)
  } catch {
    toastStore.error('無法儲存區域網路設定')
  } finally {
    lanBusy.value = false
  }
}

async function copyLanUrl(url) {
  try {
    await navigator.clipboard.writeText(url)
    toastStore.success('已複製連線網址')
  } catch {
    toastStore.error('無法複製網址')
  }
}

function openQrCode(url) {
  selectedLanUrl.value = url
  showQrCode.value = true
}

async function confirmRestart() {
  showRestartConfirm.value = false
  toastStore.info('正在關閉服務並重新啟動…', 8000)
  try {
    await restartDesktopApp()
  } catch {
    toastStore.error('重新啟動失敗，請重試')
  }
}
</script>

<template>
  <div>
    <div class="mb-6">
      <h2 class="text-xl font-semibold text-[var(--text-primary)] mb-2">桌面視窗</h2>
      <p class="text-sm text-[var(--text-muted)]">
        調整 NASSAV 桌面程式視窗外觀。設定保存在本機，登入後立即生效。
      </p>
    </div>

    <div class="space-y-6">
      <div class="desktop-window-card rounded-xl border border-[var(--border-color)] p-4">
        <div class="flex items-center justify-between gap-4">
          <div class="min-w-0">
            <div class="font-medium text-[var(--text-primary)]">無邊框</div>
            <div class="text-sm text-[var(--text-secondary)]">
              隱藏系統選單列並合併標題列。可拖曳頂部導航列移動視窗。
            </div>
          </div>
          <button
            type="button"
            class="desktop-switch"
            :class="borderless ? 'is-on' : 'is-off'"
            :disabled="busy"
            :aria-pressed="borderless"
            @click="desktopWindow.setBorderless(!borderless)"
          >
            <span
              class="desktop-switch-knob"
              :class="borderless ? 'translate-x-6' : 'translate-x-1'"
            />
          </button>
        </div>

        <div
          class="mt-4 flex items-center justify-between gap-4 border-t border-[var(--border-color)] pt-4"
        >
          <div class="min-w-0">
            <div class="font-medium text-[var(--text-primary)]">全螢幕</div>
            <div class="text-sm text-[var(--text-secondary)]">
              以系統全螢幕顯示（含工作列）。按 Esc 可退出；退出後此開關會同步更新。
            </div>
          </div>
          <button
            type="button"
            class="desktop-switch"
            :class="fullscreen ? 'is-on' : 'is-off'"
            :disabled="busy"
            :aria-pressed="fullscreen"
            @click="desktopWindow.setFullscreen(!fullscreen)"
          >
            <span
              class="desktop-switch-knob"
              :class="fullscreen ? 'translate-x-6' : 'translate-x-1'"
            />
          </button>
        </div>
      </div>

      <div
        v-if="lan"
        class="desktop-window-card rounded-xl border border-[var(--border-color)] p-4"
      >
        <div class="flex items-center justify-between gap-4">
          <div class="min-w-0">
            <div class="font-medium text-[var(--text-primary)]">區域網路存取</div>
            <div class="text-sm text-[var(--text-secondary)]">
              讓同一 Wi-Fi 的 iPhone Safari 開啟這個網站。API
              仍只聽本機，影片需要登入。變更在下次啟動後生效。
            </div>
          </div>
          <button
            type="button"
            class="desktop-switch"
            :class="lanEnabled ? 'is-on' : 'is-off'"
            :disabled="lanBusy"
            :aria-pressed="lanEnabled"
            @click="toggleLanAccess"
          >
            <span
              class="desktop-switch-knob"
              :class="lanEnabled ? 'translate-x-6' : 'translate-x-1'"
            />
          </button>
        </div>

        <div class="mt-4 border-t border-[var(--border-color)] pt-4">
          <p v-if="lan.restartRequired" class="text-sm text-[var(--text-secondary)]">
            已記住這個選擇。重新啟動 NASSAV 後才會開始或停止區域網路接聽。
          </p>
          <p v-else-if="lan.active" class="text-sm text-[var(--text-secondary)]">
            目前已對區域網路開放。手機與這台電腦須在同一個私人網路。
          </p>
          <p v-else class="text-sm text-[var(--text-secondary)]">目前只接受這台電腦自己的連線。</p>

          <ul v-if="lan.urls.length" class="mt-3 flex flex-col gap-2">
            <li
              v-for="url in lan.urls"
              :key="url"
              class="flex items-center gap-2 rounded-lg bg-[var(--bg-sunk)] px-3 py-2"
            >
              <span
                class="min-w-0 flex-1 truncate text-sm font-medium text-[var(--text-primary)]"
                >{{ url }}</span
              >
              <button
                type="button"
                class="flex shrink-0 items-center gap-1.5 rounded-lg border border-[var(--border-color)] bg-[var(--bg-secondary)] px-3 py-1.5 text-sm font-medium text-[var(--text-primary)] transition-colors duration-200 hover:bg-[var(--bg-picked)]"
                :aria-label="`顯示 ${url} 的 QR Code`"
                @click="openQrCode(url)"
              >
                <svg class="h-4 w-4" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                  <path
                    d="M3 3h8v8H3V3zm2 2v4h4V5H5zm8-2h8v8h-8V3zm2 2v4h4V5h-4zM3 13h8v8H3v-8zm2 2v4h4v-4H5zm8-2h3v3h-3v-3zm5 0h3v3h-3v-3zm-5 5h3v3h-3v-3zm4-1h2v2h-2v-2zm3 1h1v3h-3v-1h2v-2z"
                  />
                </svg>
                掃碼
              </button>
              <button
                type="button"
                class="shrink-0 rounded-lg border border-[var(--border-color)] bg-[var(--bg-secondary)] px-3 py-1.5 text-sm font-medium text-[var(--text-primary)] transition-colors duration-200 hover:bg-[var(--bg-picked)]"
                @click="copyLanUrl(url)"
              >
                複製
              </button>
            </li>
          </ul>
          <p v-else class="mt-3 text-sm text-[var(--text-muted)]">
            找不到私人 IPv4。請先連上區域網路，再重新開啟這個設定頁。
          </p>

          <p class="mt-3 text-sm text-[var(--text-secondary)]">
            Windows 防火牆若擋下連線，只對私人設定檔放行 TCP 9780。不要把這個連接埠轉到網際網路。
          </p>

          <button
            v-if="lan.restartRequired && canRestartDesktopApp()"
            type="button"
            class="mt-4 rounded-lg bg-[var(--accent-primary)] px-3 py-2 text-sm font-medium text-[var(--on-accent)] transition-colors duration-200 hover:brightness-110"
            @click="showRestartConfirm = true"
          >
            重新啟動以套用
          </button>
        </div>
      </div>
    </div>

    <ConfirmDialog
      v-model:show="showRestartConfirm"
      title="重新啟動 NASSAV"
      message="會關閉視窗與背景服務（包含 API、Workers 與 Redis），然後重新啟動整個程式。進行中的下載與播放會中斷。"
      confirm-text="重新啟動"
      cancel-text="取消"
      type="warning"
      @confirm="confirmRestart"
    />
    <QrCodeDialog v-model:show="showQrCode" :url="selectedLanUrl" />
  </div>
</template>

<style scoped>
.desktop-window-card {
  background: var(--bg-secondary);
}

.desktop-switch {
  position: relative;
  display: inline-flex;
  height: 1.5rem;
  width: 2.75rem;
  flex-shrink: 0;
  align-items: center;
  border-radius: 9999px;
  transition: background-color 0.2s ease;
}

.desktop-switch:disabled {
  opacity: 0.4;
}

.desktop-switch.is-on {
  background: var(--accent-primary);
}

.desktop-switch.is-off {
  background: color-mix(in srgb, var(--text-primary) 28%, var(--bg-sunk));
}

.desktop-switch-knob {
  display: inline-block;
  height: 1rem;
  width: 1rem;
  border-radius: 9999px;
  background: var(--text-inverse);
  box-shadow: 0 0 0 1px color-mix(in srgb, var(--text-primary) 16%, transparent);
  transition: transform 0.2s ease;
}
</style>

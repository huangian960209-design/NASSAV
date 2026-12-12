<script setup>
import { onBeforeUnmount, ref, watch } from 'vue'
import QRCode from 'qrcode'

const props = defineProps({
  show: {
    type: Boolean,
    default: false,
  },
  url: {
    type: String,
    default: '',
  },
  networkHint: { type: String, default: '手機須與這台電腦連接同一個私人網路。' },
})

const emit = defineEmits(['update:show'])

const qrCodeUrl = ref('')
const generationFailed = ref(false)

watch(
  () => [props.show, props.url],
  async ([show, url], _previous, onCleanup) => {
    let cancelled = false
    onCleanup(() => {
      cancelled = true
    })

    qrCodeUrl.value = ''
    generationFailed.value = false
    if (!show || !url) return

    try {
      const dataUrl = await QRCode.toDataURL(url, {
        errorCorrectionLevel: 'M',
        margin: 3,
        width: 280,
      })
      if (!cancelled) qrCodeUrl.value = dataUrl
    } catch {
      if (!cancelled) generationFailed.value = true
    }
  },
  { immediate: true }
)

watch(
  () => props.show,
  (show) => {
    if (show) {
      document.addEventListener('keydown', handleKeydown)
    } else {
      document.removeEventListener('keydown', handleKeydown)
    }
  },
  { immediate: true }
)

onBeforeUnmount(() => {
  document.removeEventListener('keydown', handleKeydown)
})

function handleKeydown(event) {
  if (event.key === 'Escape') close()
}

function close() {
  emit('update:show', false)
}
</script>

<template>
  <Teleport to="body">
    <Transition name="qr-dialog">
      <div
        v-if="show"
        class="qr-dialog-backdrop fixed inset-0 z-[10000] flex items-center justify-center p-4 backdrop-blur"
        @click.self="close"
      >
        <div
          class="w-full max-w-sm rounded-2xl border border-[var(--border-color)] bg-[var(--bg-secondary)] p-6 shadow-lg"
          role="dialog"
          aria-modal="true"
          aria-labelledby="qr-dialog-title"
          aria-describedby="qr-dialog-description"
        >
          <div class="flex items-start justify-between gap-4">
            <div>
              <h3 id="qr-dialog-title" class="text-lg font-semibold text-[var(--text-primary)]">
                掃描 QR Code
              </h3>
              <p id="qr-dialog-description" class="mt-1 text-sm text-[var(--text-secondary)]">
                使用手機相機掃描，即可開啟 NASSAV。
              </p>
            </div>
            <button
              type="button"
              class="shrink-0 rounded-lg p-2 text-[var(--text-secondary)] transition-colors duration-200 hover:bg-[var(--bg-picked)] hover:text-[var(--text-primary)]"
              aria-label="關閉 QR Code"
              @click="close"
            >
              <svg
                class="h-5 w-5"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                stroke-width="2"
                aria-hidden="true"
              >
                <path stroke-linecap="round" d="M6 6l12 12M18 6L6 18" />
              </svg>
            </button>
          </div>

          <div class="mt-5 flex min-h-64 items-center justify-center">
            <img
              v-if="qrCodeUrl"
              :src="qrCodeUrl"
              :alt="`連線網址 ${url} 的 QR Code`"
              class="h-64 w-64 rounded-lg"
            />
            <p v-else-if="generationFailed" class="text-sm text-[var(--accent-danger)]">
              無法產生 QR Code，請改用複製網址。
            </p>
            <p v-else class="text-sm text-[var(--text-muted)]">正在產生 QR Code…</p>
          </div>

          <p
            class="mt-4 break-all rounded-lg bg-[var(--bg-sunk)] px-3 py-2 text-center text-sm font-medium text-[var(--text-primary)]"
          >
            {{ url }}
          </p>
          <p class="mt-3 text-center text-xs text-[var(--text-muted)]">
            {{ networkHint }}
          </p>
        </div>
      </div>
    </Transition>
  </Teleport>
</template>

<style scoped>
.qr-dialog-backdrop {
  background: color-mix(in srgb, var(--bg-primary) 78%, transparent);
}

.qr-dialog-enter-active,
.qr-dialog-leave-active {
  transition: opacity 0.2s ease;
}

.qr-dialog-enter-active > div,
.qr-dialog-leave-active > div {
  transition:
    opacity 0.2s ease,
    transform 0.2s ease;
}

.qr-dialog-enter-from,
.qr-dialog-leave-to {
  opacity: 0;
}

.qr-dialog-enter-from > div,
.qr-dialog-leave-to > div {
  opacity: 0;
  transform: scale(0.96) translateY(0.5rem);
}
</style>

<script setup>
import { computed, ref } from 'vue'
import { buildBookmarkletHref } from '../../lib/bookmarklet.js'

const props = defineProps({
  appOrigin: {
    type: String,
    default: '',
  },
})

const originInput = ref('')
const copyHint = ref('')

const effectiveOrigin = computed(() => {
  const custom = originInput.value.trim().replace(/\/$/, '')
  if (custom) return custom
  const fromProp = String(props.appOrigin || '').replace(/\/$/, '')
  if (fromProp) return fromProp
  if (typeof window !== 'undefined') return window.location.origin
  return ''
})

const bookmarkletHref = computed(() => {
  if (!effectiveOrigin.value) return ''
  return buildBookmarkletHref(effectiveOrigin.value)
})

async function copyBookmarklet() {
  if (!bookmarkletHref.value) return
  copyHint.value = ''
  try {
    await navigator.clipboard.writeText(bookmarkletHref.value)
    copyHint.value = '已複製書籤程式碼，請貼到瀏覽器書籤的「網址」欄位'
  } catch {
    copyHint.value = '無法寫入剪貼簿，請改為拖曳左側按鈕到書籤列'
  }
}
</script>

<template>
  <div>
    <div class="mb-6">
      <h2 class="text-xl font-semibold text-text-primary mb-2">書籤小工具</h2>
      <p class="text-sm text-text-muted">
        在外部影片頁點一下書籤，會開啟 NASSAV 新增頁並預填 AVID、來源頁網址與可取得的標題。在 JavRate
        女優詳情頁點同一顆書籤，會帶入生日、三圍與罩杯，並打開演員庫裡對應的個人資料。外站不會直接呼叫受保護
        API。
      </p>
    </div>

    <div class="space-y-6">
      <div class="rounded-xl border border-[var(--border-color)] bg-[var(--bg-secondary)] p-4">
        <label for="bookmarklet-origin" class="block text-sm font-medium text-text-primary mb-2">
          NASSAV 網址（選填）
        </label>
        <p class="text-xs text-text-muted mb-3">
          預設為目前造訪的網址。若您透過其他網域或反向代理開啟前端，請填寫實際入口，例如
          <span class="text-text-secondary">https://192.168.1.10:9780</span>
        </p>
        <input
          id="bookmarklet-origin"
          v-model="originInput"
          type="url"
          :placeholder="appOrigin || 'https://127.0.0.1:9780'"
          class="w-full rounded-lg border border-[var(--border-color)] bg-[var(--bg-sunk)] px-4 py-3 text-sm text-[var(--text-primary)] transition-colors duration-200 focus:border-[var(--accent-primary)] focus:outline-none"
        />
      </div>

      <div class="space-y-4 rounded-xl border border-[var(--border-color)] bg-[var(--bg-secondary)] p-4">
        <h3 class="text-sm font-semibold uppercase tracking-wider text-[var(--text-primary)]">
          安裝方式
        </h3>
        <ol class="list-decimal list-inside space-y-2 text-sm text-text-secondary">
          <li>將下方「加入 NASSAV」按鈕拖曳到瀏覽器書籤列，或複製連結後新增書籤。</li>
          <li>在外部影片站（如 MissAV、Jable）開啟作品頁，或在 JavRate 開啟女優詳情頁。</li>
          <li>點書籤。影片頁會進入新增頁並預填編號；女優頁會進入演員個人資料，確認後再儲存。</li>
        </ol>

        <div class="flex flex-wrap items-center gap-3 pt-2">
          <a
            v-if="bookmarkletHref"
            :href="bookmarkletHref"
            class="inline-flex items-center gap-2 rounded-lg bg-[var(--accent-primary)] px-4 py-2.5 text-sm font-semibold text-[var(--on-accent)] shadow-md transition-colors duration-200 hover:brightness-110"
            draggable="true"
            @click.prevent
          >
            <img src="/brand-mark.png" alt="" class="h-5 w-5 rounded-full object-cover" width="20" height="20" />
            加入 NASSAV
          </a>
          <button
            type="button"
            class="inline-flex items-center gap-2 rounded-xl border border-[var(--border-color)] bg-[var(--bg-sunk)] px-4 py-3 text-sm font-medium text-[var(--text-primary)] transition-colors duration-200 hover:border-[var(--accent-primary)] disabled:opacity-50"
            :disabled="!bookmarkletHref"
            @click="copyBookmarklet"
          >
            <svg class="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path
                stroke-linecap="round"
                stroke-linejoin="round"
                stroke-width="2"
                d="M8 16H6a2 2 0 01-2-2V6a2 2 0 012-2h8a2 2 0 012 2v2m-6 12h8a2 2 0 002-2v-8a2 2 0 00-2-2h-8a2 2 0 00-2 2v8a2 2 0 002 2z"
              />
            </svg>
            複製書籤連結
          </button>
        </div>
        <p v-if="copyHint" class="text-xs text-accent-primary">{{ copyHint }}</p>
        <p class="text-xs text-text-muted">
          目前書籤指向：<span class="text-text-secondary break-all">{{ effectiveOrigin || '—' }}/add</span>
        </p>
      </div>
    </div>
  </div>
</template>

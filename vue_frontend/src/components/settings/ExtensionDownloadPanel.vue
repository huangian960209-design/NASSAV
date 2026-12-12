<script setup>
import { onMounted, ref } from 'vue'

const release = ref(null)
const loading = ref(true)
const downloadUrl = `${import.meta.env.BASE_URL}extensions/nassav-media-harvest-chrome.zip`
onMounted(async () => {
  try {
    const response = await fetch(`${import.meta.env.BASE_URL}extensions/release.json`, { cache: 'no-store' })
    if (!response.ok) throw new Error('No package')
    const data = await response.json()
    if (data.version && data.builtAt) release.value = data
  } catch {
    release.value = null
  } finally {
    loading.value = false
  }
})
</script>

<template>
  <section class="extension-download-panel">
    <div>
      <h2 class="text-xl font-semibold mb-2">擴充功能</h2>
      <p class="text-sm text-text-muted">下載 NASSAV : X 下載器，用於在 X（Twitter）下載圖片與影片。</p>
    </div>
    <div class="bg-secondary rounded-xl border border-white/10 p-4 space-y-3">
      <h3 class="font-semibold">NASSAV : X 下載器 · Chrome / Edge</h3>
      <p class="text-sm text-text-secondary">支援 Chrome 與 Edge。下載套件後，請依照下方步驟安裝。</p>
      <p class="text-xs text-text-muted">基於上游開源專案 TwitterMediaHarvest（Elton H.Y. Chou，MPL-2.0 授權）封裝。</p>
      <p v-if="loading" role="status" class="text-sm text-text-muted">正在確認下載版本…</p>
      <template v-else-if="release">
        <p class="text-sm text-text-muted">版本 {{ release.version }} · 打包時間 {{ new Date(release.builtAt).toLocaleString('zh-TW') }}</p>
        <a :href="`${downloadUrl}?v=${encodeURIComponent(release.builtAt)}`" download class="inline-flex items-center gap-2 rounded-lg px-4 py-2 bg-accent-primary text-white hover:opacity-80 transition-colors duration-200">
          <svg class="w-5 h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M12 3v12m-5-5 5 5 5-5M4 16v5h16v-5" /></svg>
          下載擴充功能 ZIP
        </a>
      </template>
      <p v-else role="status" class="text-sm text-text-muted">目前尚未提供套件，請先執行專案的打包腳本後重新部署前端。</p>
    </div>
    <div class="space-y-3 text-sm text-text-secondary">
      <h3 class="font-semibold text-text-primary">安裝與更新</h3>
      <ol class="list-decimal pl-5 space-y-2">
        <li>下載 ZIP，將它完整解壓縮至電腦上固定的資料夾。</li>
        <li>Chrome 開啟 chrome://extensions；Edge 開啟 edge://extensions。</li>
        <li>開啟「開發人員模式」，點選「載入未封裝項目」，選取含 manifest.json 的解壓縮資料夾。</li>
        <li>更新時將新套件解壓至原資料夾，再於擴充功能管理頁點選「重新載入」。</li>
      </ol>
      <p>安裝後請保留該資料夾。這是本機開發套件，需手動安裝與更新；Firefox 不支援此 Chrome 套件。</p>
    </div>
  </section>
</template>

<style src="../../styles/extension-download.css"></style>

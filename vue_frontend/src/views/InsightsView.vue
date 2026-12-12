<script setup>
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { insightsApi, resourceApi } from '../api/index.js'
import CustomSelect from '../components/CustomSelect.vue'
import ConfirmDialog from '../components/ConfirmDialog.vue'
import InsightsVideoPlayer from '../components/InsightsVideoPlayer.vue'
import InsightsRelationshipMap from '../components/InsightsRelationshipMap.vue'
import InsightsCalendar from '../components/InsightsCalendar.vue'
import { durationLabel, recommendationReason } from '../lib/insights-presentation.js'
import { flushInsights, setInsightsConfiguration } from '../lib/insights-collector.js'
import { usePrivateViewing } from '../composables/usePrivateViewing.js'
import { useToastStore } from '../stores/toast.js'

const toast = useToastStore()
const embedded = window.parent !== window
const today = new Date()
const localDate = (date) =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
const start = ref(`${today.getFullYear()}-01-01`)
const end = ref(localDate(today))
const preset = ref('year')
const tab = ref('overview')
const groups = [['概覽',['overview']],['內容偏好',['videos','people','tags']],['觀看行為',['timeline']],['影片片段',['segments']],['收藏與成就',['photos','achievements']],['年度回顧',['wrapped']]]
const group = computed(() => groups.find(([,keys]) => keys.includes(tab.value)))
const data = ref(null)
const settings = ref(null)
const loading = ref(false)
const busy = ref(false)
const error = ref('')
const { privateViewing, togglePrivate } = usePrivateViewing()
const highlightCollection = ref(null)
const collections = ref([])
const selectedCollection = ref('')
const showClear = ref(false)
const player = ref(null)
const recap = ref(null)
const chapter = ref(0)
const year = ref(today.getFullYear())
const recapYear = computed(() => recap.value?.summary?.year || year.value)
const autoplay = ref(false)
const recapHost = ref(null)
let slideTimer = null
let requestId = 0
let touchStart = 0
const button =
  'shrink-0 rounded-lg border border-white/10 bg-bg-secondary px-4 py-2 text-text-primary transition-colors duration-200 hover:bg-bg-primary disabled:opacity-50'
const tabs = [
  ['overview', '概覽'],
  ['videos', '影片'],
  ['people', '人物'],
  ['tags', '標籤'],
  ['timeline', '時間分布'],
  ['segments', '片段'],
  ['photos', '照片'],
  ['achievements', '成就'],
  ['wrapped', '年度回顧'],
  ['settings', '資料設定'],
]
const periods = [
  { value: 'week', label: '最近七天' },
  { value: 'month', label: '本月' },
  { value: 'year', label: '今年' },
  { value: 'custom', label: '自訂期間' },
]
const summary = computed(() => data.value?.summary || {})
const metrics = computed(() => [
  ['有效播放', durationLabel(summary.value.watch_seconds)],
  ['觀看影片', `${summary.value.videos || 0} 部`],
  ['活躍天數', `${summary.value.active_days || 0} 天`],
  ['重播內容', durationLabel(summary.value.replay_seconds)],
])
const timeline = computed(() =>
  Object.entries(data.value?.timeline || {}).filter(([, seconds]) => seconds > 0).sort(([a], [b]) => a.localeCompare(b))
)
const maxDay = computed(() => Math.max(1, ...timeline.value.map(([, seconds]) => seconds)))
const trendPoints = computed(() => {
  const first = Date.parse(start.value + 'T12:00:00')
  const span = Math.max(86400000, Date.parse(end.value + 'T12:00:00') - first)
  return timeline.value.map(([date, seconds]) => ({ date, seconds, x: 10 + (Date.parse(date + 'T12:00:00') - first) / span * 580, y: 145 - seconds / maxDay.value * 130 }))
})
const maxHour = computed(() => Math.max(1, ...Object.values(data.value?.hours || {})))
const weights = [
  ['time', '觀看時間'],
  ['replay', '重播內容'],
  ['favorite', '收藏'],
  ['coverage', '覆蓋率'],
  ['recent', '近期活躍'],
]
const formatTime = durationLabel

async function load() {
  const id = ++requestId
  loading.value = true
  error.value = ''
  try {
    await flushInsights()
    const response = await insightsApi.overview({ start: start.value, end: end.value })
    if (id === requestId) data.value = response.data
  } catch (err) {
    if (id === requestId) error.value = err?.message || '洞察載入失敗，請重試'
  } finally {
    if (id === requestId) loading.value = false
  }
}
function changePeriod() {
  if (preset.value === 'custom') return
  const date = new Date()
  end.value = localDate(date)
  if (preset.value === 'week') date.setDate(date.getDate() - 6)
  if (preset.value === 'month') date.setDate(1)
  if (preset.value === 'year') date.setMonth(0, 1)
  start.value = localDate(date)
  void load()
}
async function saveSettings(patch) {
  busy.value = true
  try {
    const response = await insightsApi.updateSettings(patch)
    settings.value = response.data
    setInsightsConfiguration(response.data)
    toast.success('洞察設定已更新')
  } catch (err) {
    toast.error(err?.message || '設定儲存失敗')
  } finally {
    busy.value = false
  }
}
async function clear() {
  busy.value = true
  try {
    await insightsApi.clear()
    const result = await insightsApi.settings()
    settings.value = result.data
    setInsightsConfiguration(result.data)
    recap.value = null
    await load()
    toast.success('統計已清除，記錄已暫停')
  } catch (err) {
    toast.error(err?.message || '清除失敗')
  } finally {
    busy.value = false
  }
}
async function buildRecap() {
  autoplay.value = false
  busy.value = true
  try {
    const response = await insightsApi.recap(year.value)
    recap.value = response.data
    chapter.value = 0
  } catch (err) {
    toast.error(err?.message || '回顧載入失敗')
  } finally {
    busy.value = false
  }
}
function move(step) {
  if (!recap.value) return
  chapter.value = Math.max(0, Math.min(recap.value.chapters.length - 1, chapter.value + step))
  if (chapter.value === recap.value.chapters.length - 1) autoplay.value = false
}
function keydown(event) {
  if (tab.value !== 'wrapped' || !recap.value || /INPUT|SELECT|TEXTAREA/.test(event.target.tagName))
    return
  if (event.key === 'ArrowRight') {
    event.preventDefault()
    move(1)
  }
  if (event.key === 'ArrowLeft') {
    event.preventDefault()
    move(-1)
  }
}
async function fullscreen() {
  try {
    await recapHost.value?.requestFullscreen?.()
  } catch {
    toast.error('此裝置無法開啟全螢幕')
  }
}
function downloadCard() {
  const c = recap.value?.chapters[chapter.value]
  if (!c) return
  const canvas = document.createElement('canvas')
  canvas.width = 1080
  canvas.height = 1350
  const ctx = canvas.getContext('2d')
  const style = getComputedStyle(document.body)
  ctx.fillStyle = style.getPropertyValue('--bg-secondary').trim()
  ctx.fillRect(0, 0, 1080, 1350)
  ctx.fillStyle = style.getPropertyValue('--text-primary').trim()
  ctx.font = '36px sans-serif'
  ctx.fillText(`Nyxia Replay · ${recapYear.value}`, 80, 140)
  ctx.font = 'bold 64px sans-serif'
  ctx.fillText(c.title, 80, 300)
  ctx.font = '42px sans-serif'
  const lines = []
  let line = ''
  for (const char of c.text) {
    if (ctx.measureText(line + char).width > 900) {
      lines.push(line)
      line = ''
    }
    line += char
  }
  lines.push(line)
  lines.slice(0, 15).forEach((text, index) => ctx.fillText(text, 80, 440 + index * 54))
  const a = document.createElement('a')
  a.href = canvas.toDataURL('image/png')
  a.download = `nyxia-replay-${recapYear.value}-${chapter.value + 1}.png`
  a.click()
}
async function favorite(item) {
  busy.value = true
  try {
    if (item.target.startsWith('x:'))
      await insightsApi.updateXVideo(item.target, { is_favorite: !item.favorite })
    else await resourceApi.updateStatus(item.target, { is_favorite: !item.favorite })
    await load()
  } catch (err) {
    toast.error(err?.message || '收藏更新失敗')
  } finally {
    busy.value = false
  }
}
async function highlights() {
  busy.value = true
  try {
    const result = await insightsApi.highlights({ start: start.value, end: end.value })
    highlightCollection.value = (await insightsApi.collection(result.data.id)).data
    selectedCollection.value = result.data.id
    collections.value = (await insightsApi.collections()).data
    toast.success(`已建立「${result.data.name}」收藏清單`)
  } catch (err) {
    toast.error(err?.message || '精華清單建立失敗')
  } finally {
    busy.value = false
  }
}
async function loadCollection() {
  if (!selectedCollection.value) {
    highlightCollection.value = null
    return
  }
  try {
    highlightCollection.value = (await insightsApi.collection(selectedCollection.value)).data
  } catch (err) {
    toast.error(err?.message || '清單載入失敗')
  }
}
watch(autoplay, (value) => {
  clearInterval(slideTimer)
  if (value) slideTimer = setInterval(() => move(1), 6000)
})
watch(tab, () => {
  autoplay.value = false
})
function pauseWhenHidden() {
  if (document.hidden) autoplay.value = false
}
onMounted(async () => {
  document.addEventListener('visibilitychange', pauseWhenHidden)
  document.addEventListener('keydown', keydown)
  try {
    const response = await insightsApi.settings()
    settings.value = response.data
    setInsightsConfiguration(response.data)
    collections.value = (await insightsApi.collections()).data
  } catch {
    error.value = '無法讀取統計設定，請重新整理'
  }
  await load()
})
onBeforeUnmount(() => {
  requestId += 1
  clearInterval(slideTimer)
  document.removeEventListener('keydown', keydown)
  document.removeEventListener('visibilitychange', pauseWhenHidden)
})
</script>

<template>
  <div class="flex flex-col gap-6 text-text-primary">
    <header class="flex flex-wrap items-end justify-between gap-4">
      <div class="flex flex-col gap-2">
        <p class="text-sm tracking-widest text-accent-primary">YOUR VIDEO INSIGHTS</p>
        <h1 class="text-3xl font-semibold">觀看洞察</h1>
        <p class="text-text-secondary">
          探索你的影片世界。所有分析於本機完成，無需 AI 或 API Key。
        </p>
      </div>
      <div class="flex flex-wrap items-center gap-3">
        <button :class="button" @click="tab = 'settings'">資料設定</button><label class="flex items-center gap-2 text-sm"
          ><input v-model="privateViewing" type="checkbox" @change="togglePrivate" />隱私觀看</label
        >
        <CustomSelect
          v-model="preset"
          :options="periods"
          aria-label="統計期間"
          @change="changePeriod"
        />
        <button :class="button" :disabled="loading" @click="load">重新整理</button>
      </div>
    </header>
    <form
      v-if="preset === 'custom'"
      class="flex flex-wrap items-center gap-3"
      @submit.prevent="load"
    >
      <label
        >開始 <input v-model="start" type="date" required class="rounded-lg bg-bg-secondary p-2"
      /></label>
      <label
        >結束 <input v-model="end" type="date" required class="rounded-lg bg-bg-secondary p-2"
      /></label>
      <button :class="button" :disabled="loading">套用</button>
    </form>
    <p
      v-if="settings && !settings.enabled"
      class="rounded-lg border border-white/10 bg-bg-secondary p-4 text-text-secondary"
    >
      統計記錄已暫停。既有資料仍可瀏覽，可在資料設定中重新啟用。
    </p>
    <p v-if="error" role="alert" class="text-accent-danger">{{ error }}</p>
    <p v-if="loading" role="status" class="text-text-muted">正在整理觀看軌跡…</p>
    <nav class="flex flex-wrap gap-2" aria-label="洞察分類"><button v-for="[label,keys] in groups" :key="label" :class="[button, keys.includes(tab) ? 'text-accent-primary' : 'text-text-secondary']" :aria-current="keys.includes(tab) ? 'page' : undefined" @click="tab = keys[0]">{{ label }}</button></nav><nav v-if="group && group[1].length > 1" class="flex gap-3" aria-label="分類子頁"><button v-for="key in group[1]" :key="key" :class="[button,tab === key ? 'text-accent-primary' : '']" @click="tab = key">{{ tabs.find(item => item[0] === key)?.[1] }}</button></nav>
    <InsightsVideoPlayer
      v-if="player"
      :key="`${player.target}:${player.start || 0}`"
      :target="player.target"
      :start="player.start || 0"
      :end="player.end || 0"
    />
    <button v-if="player" :class="button" @click="player = null">關閉播放</button>

    <template v-if="data">
      <section v-if="tab === 'overview'" class="flex flex-col gap-6">
        <button class="wrapped-banner flex flex-wrap items-center justify-between gap-6 rounded-2xl border border-white/10 p-8 text-left" @click="tab = 'wrapped'; buildRecap()"><span class="flex flex-col gap-3"><span class="text-sm tracking-widest">YOUR YEAR IN VIDEO</span><span class="text-4xl font-semibold">{{ today.getFullYear() }} Wrapped</span><span>每一次觀看，都留下屬於你的軌跡。</span></span><span class="rounded-lg border border-white/10 px-5 py-3">探索年度回顧 →</span></button><div class="grid grid-cols-2 gap-4 md:grid-cols-4">
          <article
            v-for="[label, value] in metrics"
            :key="label"
            class="rounded-lg border border-white/10 bg-bg-secondary p-6 shadow-sm"
          >
            <p class="text-sm text-text-secondary">{{ label }}</p>
            <p class="mt-3 text-3xl font-semibold">{{ value }}</p>
          </article>
        </div>
        <p class="text-sm text-text-muted">
          {{ start }} → {{ end }} ·
          有效播放扣除暫停、緩衝與跳轉；多播放器的有效時間分別累計。舊觀看次數不推算成觀看時長。
        </p>
        <div class="grid grid-cols-12 gap-4"><article class="insights-card col-span-12 flex flex-col gap-4 p-6 lg:col-span-7"><h2 class="text-xl">觀看時間趨勢</h2><p v-if="!timeline.length" class="text-text-muted">此期間尚無有效播放資料。</p><svg v-else viewBox="0 0 600 160" class="h-40 w-full text-accent-primary" role="img" aria-label="每日有效播放趨勢"><polyline :points="trendPoints.map(point => point.x + ',' + point.y).join(' ')" fill="none" stroke="currentColor" stroke-width="3" /><circle v-for="point in trendPoints" :key="point.date" :cx="point.x" :cy="point.y" r="4" fill="currentColor"><title>{{ point.date }} · {{ formatTime(point.seconds) }}</title></circle></svg><p class="text-xs text-text-muted">{{ start }} → {{ end }} · 僅呈現實際記錄</p></article><article class="insights-card col-span-12 flex flex-col gap-4 p-6 lg:col-span-5"><h2 class="text-xl">觀看偏好</h2><div v-for="item in data.tags.slice(0,5)" :key="item.name" class="flex flex-col gap-2"><div class="flex justify-between gap-4"><span>{{ item.name }}</span><span class="text-text-secondary">{{ formatTime(item.seconds) }}</span></div><progress class="w-full" :value="item.seconds" :max="Math.max(1,...data.tags.map(tag => tag.seconds))" /></div><p v-if="!data.tags.length" class="text-text-muted">有標籤的觀看紀錄累積後，會顯示偏好分布。</p></article></div><div class="grid gap-4 lg:grid-cols-2">
          <article
            class="flex flex-col gap-4 rounded-lg border border-white/10 bg-bg-secondary p-6"
          >
            <h2 class="text-xl">觀看軌跡</h2>
            <InsightsCalendar :start="start" :end="end" :timeline="data.timeline" />
            <p v-if="!summary.watch_seconds" class="text-text-secondary">
              還沒有實際播放紀錄。從資源詳情的「站內播放」開始，洞察會逐步累積。
            </p>
          </article>
          <article
            class="flex flex-col gap-4 rounded-lg border border-white/10 bg-bg-secondary p-6"
          >
            <h2 class="text-xl">你的觀看偏好</h2>
            <p>{{ data.analysis.narrative }}</p>
            <p
              v-for="personality in data.analysis.personalities"
              :key="personality.name"
              class="text-accent-primary"
            >
              {{ personality.name }} · {{ personality.score }} 分
            </p>
            <p class="text-sm text-text-muted">
              根據觀看行為的娛樂分類，並非真實人格評估。少於三部或十分鐘時不產生分類。
            </p>
          </article>
        </div>
        <article class="flex flex-col gap-3 rounded-lg border border-white/10 bg-bg-secondary p-6">
          <h2 class="text-xl">你的影片宇宙</h2>
          <InsightsRelationshipMap :edges="data.relationships" />
        </article>
        <article class="flex flex-col gap-3 rounded-lg border border-white/10 bg-bg-secondary p-6">
          <h2 class="text-xl">回味推薦</h2>
          <p class="text-sm text-text-muted">
            整合觀看、重播、現有收藏、覆蓋率與近期活躍權重，挑選值得再次播放的作品。
          </p>
<div class="flex gap-4 overflow-x-auto pb-3"><button v-for="item in data.recommendations" :key="item.target" class="insights-card w-60 shrink-0 overflow-hidden text-left" @click="player = item"><img :src="item.target.startsWith('x:') ? '/nassav/api/xvideos/' + item.target.slice(2) + '/cover' : resourceApi.getCoverUrl(item.target, 'medium')" :alt="item.title || item.target" loading="lazy" class="aspect-video w-full object-cover" /><span class="flex flex-col gap-2 p-4"><span class="line-clamp-2 font-medium">{{ item.title || item.target }}</span><span class="text-xs text-text-muted">{{ item.target }} · {{ formatTime(item.seconds) }}</span><span class="text-sm text-accent-primary">{{ recommendationReason(item) }}</span></span></button><p v-if="!data.recommendations.length" class="text-text-muted">完成實際觀看後，這裡會出現值得回味的作品。</p></div>
        </article>
      </section>
      <section v-if="tab === 'videos'" class="flex flex-col gap-4">
        <h2 class="text-xl">影片排行 · 最多 100 部</h2>
        <article
          v-for="(item, index) in data.videos"
          :key="item.target"
          class="flex flex-wrap items-center gap-4 rounded-lg border border-white/10 bg-bg-secondary p-4"
        >
          <span class="text-xl text-accent-primary">{{ index + 1 }}</span>
          <div class="min-w-0 flex-1">
            <p>{{ item.title || item.target }}</p>
            <p class="text-sm text-text-secondary">
              {{ formatTime(item.seconds) }} · 覆蓋
              {{ item.coverage === null ? '未知' : `${(item.coverage * 100).toFixed(1)}%` }} · 重播
              {{ formatTime(item.replay_seconds) }}
            </p>
          </div>
          <button :class="button" @click="player = item">播放</button>
          <RouterLink
            v-if="!item.target.startsWith('x:')"
            :to="item.url"
            :target="embedded ? '_top' : undefined"
            :class="button"
            >影片詳情</RouterLink
          >
          <button :class="button" :disabled="busy" @click="favorite(item)">
            {{ item.favorite ? '取消收藏' : '收藏' }}
          </button>
        </article>
        <p v-if="!data.videos.length" class="text-text-secondary">此期間尚無觀看影片。</p>
      </section>
      <section v-if="tab === 'people' || tab === 'tags'" class="flex flex-col gap-4">
        <h2 class="text-xl">{{ tab === 'people' ? '人物' : '標籤' }}偏好排行</h2>
        <article
          v-for="(item, index) in data[tab]"
          :key="item.name"
          class="flex items-center justify-between gap-4 rounded-lg border border-white/10 bg-bg-secondary p-4"
        >
          <span>{{ index + 1 }} · {{ item.name }}</span
          ><span class="text-accent-primary">{{ formatTime(item.seconds) }}</span>
        </article>
        <p class="text-sm text-text-muted">
          同一影片可以有多位人物或標籤，時間各自計入，合計可能超過總播放時長。
        </p>
      </section>
      <section
        v-if="tab === 'timeline'"
        class="flex flex-col gap-6 rounded-lg border border-white/10 bg-bg-secondary p-6"
      >
        <h2 class="text-xl">一天中的觀看時段</h2>
        <div class="flex h-48 items-end gap-1" role="img" aria-label="24 小時觀看時間分布">
          <div
            v-for="hour in 24"
            :key="hour"
            class="flex h-full min-w-0 flex-1 flex-col justify-end gap-2 text-center"
            :title="`${hour - 1} 時：${formatTime(data.hours[String(hour - 1)])}`"
          >
            <div
              class="min-h-1 rounded-t bg-accent-primary"
              :style="{ height: `${((data.hours[String(hour - 1)] || 0) / maxHour) * 85}%` }"
            />
            <span class="text-xs text-text-muted">{{ hour - 1 }}</span>
          </div>
        </div>
        <h2 class="text-xl">每日播放</h2>
        <div v-for="[day, seconds] in timeline" :key="day" class="flex items-center gap-3">
          <span class="w-24 shrink-0 text-sm">{{ day }}</span>
          <div
            class="h-2 rounded bg-accent-primary"
            :style="{ width: `${(seconds / maxDay) * 60}%` }"
          />
          <span class="text-sm text-text-secondary">{{ formatTime(seconds) }}</span>
        </div>
      </section>
      <section v-if="tab === 'segments'" class="flex flex-col gap-4">
        <div class="flex flex-wrap items-center justify-between gap-3">
          <h2 class="text-xl">熱門區間建議</h2>
          <button :class="button" :disabled="busy || !data.segments.length" @click="highlights">
            確認並建立精華收藏清單
          </button>
        </div>
        <p class="text-text-secondary">
          以五秒區塊累計播放覆蓋，僅建議曾重播的區間；確認前不修改你的片段標記。
        </p>
        <article
          v-for="item in data.segments"
          :key="`${item.target}:${item.start}`"
          class="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-white/10 bg-bg-secondary p-4"
        >
          <div>
            <p>{{ item.title || item.target }}</p>
            <p class="text-sm text-text-secondary">
              {{ item.start }}–{{ item.end }} 秒 · {{ item.plays }} 次完整區塊等值播放
            </p>
          </div>
          <button :class="button" @click="player = item">播放此區間</button>
        </article>
        <p v-if="!data.segments.length" class="text-text-muted">
          重播資料仍在累積，尚無熱門區間建議。
        </p>
        <div class="flex flex-wrap items-center gap-3">
          <label for="insights-collection">播放已儲存的收藏清單</label>
          <CustomSelect
            id="insights-collection"
            v-model="selectedCollection"
            :options="[
              { value: '', label: '選擇清單' },
              ...collections.map((item) => ({ value: item.id, label: item.name })),
            ]"
            @change="loadCollection"
          />
        </div>
        <article
          v-if="highlightCollection"
          class="flex flex-col gap-3 rounded-lg border border-white/10 bg-bg-secondary p-4"
        >
          <h3 class="text-lg">已儲存：{{ highlightCollection.collection.name }}</h3>
          <button
            v-for="item in highlightCollection.items"
            :key="item.id"
            :class="button"
            @click="
              player = { target: item.resource.avid, start: item.clip_start, end: item.clip_end }
            "
          >
            {{ item.resource.original_title || item.resource.avid }} · {{ item.clip_start }}–{{
              item.clip_end
            }}
            秒
          </button>
        </article>
      </section>
      <section
        v-if="tab === 'photos'"
        class="flex flex-col gap-4 rounded-lg border border-white/10 bg-bg-secondary p-6"
      >
        <h2 class="text-xl">照片互動</h2>
        <p>
          瀏覽 {{ data.actions.PHOTO_VIEW || 0 }} 次 · 下載
          {{ data.actions.PHOTO_DOWNLOAD || 0 }} 次
        </p>
        <p class="text-text-muted">僅統計開始記錄後的操作，不以封面自動載入推算瀏覽次數。</p>
      </section>
      <section v-if="tab === 'achievements'" class="grid gap-4 md:grid-cols-3">
        <article
          v-for="achievement in data.achievements"
          :key="achievement.key"
          class="flex flex-col gap-3 rounded-lg border border-white/10 bg-bg-secondary p-6"
        >
          <h2
            class="text-xl"
            :class="achievement.unlocked ? 'text-accent-primary' : 'text-text-secondary'"
          >
            {{ achievement.name }}
          </h2>
          <p>{{ achievement.unlocked ? '已達成本期間里程碑' : '累積中的里程碑' }}</p>
          <progress class="w-full" :value="achievement.value" :max="achievement.threshold" />
          <p class="text-xs text-text-muted">
            {{ Math.floor(achievement.value) }} / {{ achievement.threshold }}
            {{ achievement.key.includes('hours') || achievement.key === 'night50' ? '秒' : '' }}
          </p>
        </article>
      </section>
      <section v-if="tab === 'wrapped'" class="flex flex-col gap-4">
        <div class="flex flex-wrap items-center gap-3">
          <CustomSelect
            v-model="year"
            :options="
              Array.from({ length: 10 }, (_, index) => ({
                value: today.getFullYear() - index,
                label: `${today.getFullYear() - index} 年`,
              }))
            "
            aria-label="回顧年份"
          /><button :class="button" :disabled="busy" @click="buildRecap">探索年度回顧</button>
        </div>
        <div
          v-if="recap"
          ref="recapHost"
          class="flex flex-col gap-4 rounded-lg border border-white/10 bg-bg-secondary p-6"
          @touchstart="touchStart = $event.changedTouches[0].clientX"
          @touchend="
            Math.abs($event.changedTouches[0].clientX - touchStart) > 50 &&
            move($event.changedTouches[0].clientX < touchStart ? 1 : -1)
          "
        >
          <p class="text-sm text-text-secondary">
            {{ recap.provisional ? '今年持續更新中，年結後保存快照' : '已保存的年度快照' }} ·
            {{ chapter + 1 }} / {{ recap.chapters.length }}
          </p>
          <progress class="w-full" :value="chapter + 1" :max="recap.chapters.length" />
          <div class="flex min-h-80 flex-col justify-center gap-6 py-8" aria-live="polite">
            <p class="text-sm tracking-widest text-accent-primary">{{ recapYear }} WRAPPED</p>
            <h2 class="text-3xl font-semibold">{{ recap.chapters[chapter].title }}</h2>
            <p class="max-w-3xl text-2xl leading-relaxed">{{ recap.chapters[chapter].text }}</p>
          </div>
          <div class="flex flex-wrap gap-3">
            <button :class="button" :disabled="chapter === 0" @click="move(-1)">上一章</button
            ><button
              :class="button"
              :disabled="chapter === recap.chapters.length - 1"
              @click="move(1)"
            >
              下一章</button
            ><button :class="button" @click="autoplay = !autoplay">
              {{ autoplay ? '暫停自動播放' : '自動播放' }}</button
            ><button :class="button" @click="fullscreen">全螢幕</button
            ><button :class="button" @click="downloadCard">儲存本章圖片</button>
          </div>
        </div>
      </section>
      <section
        v-if="tab === 'settings' && settings"
        class="flex flex-col gap-6 rounded-lg border border-white/10 bg-bg-secondary p-6"
      >
        <div class="flex flex-wrap items-center gap-3">
          <h2 class="text-xl">本機資料管理</h2>
          <button
            :class="button"
            :disabled="busy"
            @click="saveSettings({ enabled: !settings.enabled })"
          >
            {{ settings.enabled ? '暫停統計' : '啟用統計' }}</button
          ><a href="/nassav/api/insights/data" :class="button" download>匯出統計 JSON</a
          ><button
            :class="[button, 'text-accent-danger']"
            :disabled="busy"
            @click="showClear = true"
          >
            清除統計
          </button>
        </div>
        <p class="text-text-secondary">
          清除只影響洞察紀錄、成就與回顧，影片、原有觀看次數、進度與收藏均保留。清除後會暫停統計，舊裝置佇列無法重新寫回。
        </p>
        <label class="flex flex-wrap items-center gap-3"
          >原始事件保留天數<input
            v-model.number="settings.raw_retention_days"
            class="w-24 rounded-lg bg-bg-primary p-2"
            type="number"
            min="7"
            max="3650"
          /><button
            :class="button"
            :disabled="busy"
            @click="saveSettings({ raw_retention_days: settings.raw_retention_days })"
          >
            儲存期限
          </button></label
        >
        <h3 class="text-lg">偏好權重</h3>
        <label v-for="[key, label] in weights" :key="key" class="flex items-center gap-4"
          ><span class="w-24">{{ label }}</span
          ><input
            v-model.number="settings.weights[key]"
            type="range"
            min="0"
            max="100"
            class="flex-1"
          /><span class="w-8">{{ settings.weights[key] }}</span></label
        >
        <button
          :class="button"
          :disabled="busy"
          @click="saveSettings({ weights: settings.weights })"
        >
          儲存權重
        </button>
        <p class="text-sm text-text-muted">
          近期活躍半衰期為 90
          天；歷史統計保持原始數值。原始事件依保留期限由排程清理，每日聚合長期保存。
        </p>
      </section>
    </template>
    <ConfirmDialog
      v-model:show="showClear"
      title="清除觀看洞察"
      message="確定清除所有洞察事件、統計、成就和回顧快照嗎？此操作無法復原，清除後會暫停統計。"
      type="danger"
      confirm-text="清除統計"
      @confirm="clear"
    />
  </div>
</template>

<style scoped>
.wrapped-banner{background:linear-gradient(120deg,color-mix(in srgb,var(--accent-primary) 24%,var(--bg-secondary)),color-mix(in srgb,var(--accent-secondary) 22%,var(--bg-secondary)));min-height:170px}.insights-card{background:color-mix(in srgb,var(--bg-secondary) 88%,transparent);border:1px solid var(--border-color);border-radius:var(--radius-lg,16px)}progress{accent-color:var(--accent-primary)}@media(prefers-reduced-motion:reduce){*{scroll-behavior:auto!important;transition:none!important}}
</style>

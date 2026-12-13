<script setup>
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import CustomSelect from './CustomSelect.vue'
import { setSubtitleEntities } from '../lib/subtitle-entities.js'
import { subtitleEntityRequest } from '../lib/subtitles.js'
import ConfirmDialog from './ConfirmDialog.vue'
import SubtitleCarouselSelector from './SubtitleCarouselSelector.vue'
import SubtitleTaskStatus from './subtitles/SubtitleTaskStatus.vue'
import SubtitleDialog from './subtitles/SubtitleDialog.vue'
import SubtitleIcon from './subtitles/SubtitleIcon.vue'
import SubtitleCharacterDictionary from './subtitles/SubtitleCharacterDictionary.vue'
import { subtitlePresets } from '../lib/subtitle-presets.js'
import {
  activeSubtitleJob,
  installSubtitleTracks,
  releaseSubtitleRendering,
  selectSubtitle,
  subtitleLanguages,
  subtitleRequest,
  subtitleModelRequest,
} from '../lib/subtitles.js'

const props = defineProps({
  target: { type: String, required: true },
  video: { type: Object, required: true },
  controlsOnly: { type: Boolean, default: false },
  horizontalTracks: { type: Boolean, default: false },
})
const entityBook = ref({ revision: 0, characters: [], excluded: [] })
const savedEntityBook = ref({ revision: 0, characters: [], excluded: [] })
const confirmDiscardEntities = ref(false)
const pendingVersionDelete = ref(null)
async function deleteVersion() {
  const payload = pendingVersionDelete.value
  pendingVersionDelete.value = null
  if (payload) await act('POST', payload)
}
const entityMode = ref('off')
const entityError = ref('')
const entityDirty = ref(false)
const entityBusy = ref(false)
function updateEntityBook(book) {
  entityBook.value = book
  entityDirty.value = true
}
async function refreshEntities() {
  const epoch = generation
  try {
    const data = await subtitleEntityRequest(props.target, 'GET', undefined, controller?.signal)
    if (epoch !== generation || stopped || entityDirty.value || entityBusy.value) return
    entityBook.value = data
    savedEntityBook.value = JSON.parse(JSON.stringify(data))
    syncEntities()
  } catch (failure) {
    if (failure.name !== 'AbortError') entityError.value = failure.message
  }
}
function syncEntities() {
  setSubtitleEntities(props.video, {
    mode: entityMode.value,
    characters: savedEntityBook.value.characters,
  })
  try {
    localStorage.setItem('nassav-subtitle-entity-mode', entityMode.value)
  } catch {
    /* preference storage may be disabled */
  }
}
function changeEntityMode(value) {
  entityMode.value = value
  syncEntities()
}
function requestDictionaryClose(show) {
  if (show) {
    dictionaryOpen.value = true
    return
  }
  if (entityBusy.value) return
  if (entityDirty.value) confirmDiscardEntities.value = true
  else dictionaryOpen.value = false
}
function discardEntityDraft() {
  entityBook.value = JSON.parse(JSON.stringify(savedEntityBook.value))
  entityDirty.value = false
  entityError.value = ''
  confirmDiscardEntities.value = false
  dictionaryOpen.value = false
}
async function saveEntities() {
  if (entityBusy.value || busy.value || active.value) return
  const epoch = generation
  const snapshot = JSON.parse(JSON.stringify(entityBook.value))
  entityBusy.value = true
  try {
    const data = await subtitleEntityRequest(props.target, 'PUT', snapshot, controller?.signal)
    if (stopped || epoch !== generation) return
    entityBook.value = data
    savedEntityBook.value = JSON.parse(JSON.stringify(data))
    entityDirty.value = false
    entityError.value = ''
    syncEntities()
  } catch (failure) {
    if (!stopped && epoch === generation && failure.name !== 'AbortError')
      entityError.value = failure.message
  } finally {
    if (epoch === generation) entityBusy.value = false
  }
}
const tracks = ref([])
const job = ref(null)
const engineReady = ref(false)
const selected = ref('')
const outputLanguages = ref(['ja', 'en', 'zh-TW'])
const mode = computed({
  get: () =>
    outputLanguages.value.length === 1
      ? { ja: 'ja', en: 'en', 'zh-TW': 'zh' }[outputLanguages.value[0]]
      : 'all',
  set: (value) => {
    outputLanguages.value = { ja: ['ja'], en: ['en'], zh: ['zh-TW'], all: ['ja', 'en', 'zh-TW'] }[
      value
    ] || ['ja', 'en', 'zh-TW']
  },
})
const quality = ref('auto')
const translation = ref('local')
const contextEnabled = ref(subtitlePresets.fast.context)
const hyReady = ref(false)
const hyLargeReady = ref(false)
const refine = ref(false)
const rerecognize = ref(false)
const tab = ref('generate')
const initialTab = ref(false)
const chosenLanguages = ref([])
const management = ref({})
const confirmRegenerate = ref(false)
const panelTabs = [
  { key: 'manage', label: '字幕管理' },
  { key: 'generate', label: 'AI 生成' },
  { key: 'advanced', label: '進階設定' },
]

const importOpen = ref(false)
const dictionaryOpen = ref(false)
const formattingOpen = ref(false)
const formatting = ref('punctuate')
const pendingFormatting = ref(null)
const advancedOpen = ref('')
const importCandidate = ref(null)
const confirmedCount = computed(() => entityBook.value.characters.filter((c) => c.confirmed).length)
const qualityOptions = computed(() => [
  { value: 'fast', label: '快速', help: '最低資源需求' },
  { value: 'balanced', label: '平衡', help: '上下文翻譯', disabled: !hyReady.value },
  { value: 'high', label: '高品質', help: '高品質辨識與翻譯', disabled: !hyLargeReady.value },
  {
    value: 'extreme',
    label: '極致品質',
    help: '完整辨識與二次校正',
    disabled: !hyLargeReady.value,
  },
])
const recognitionLabels = {
  auto: 'ReazonSpeech（自動）',
  fast: 'Whisper base',
  balanced: 'Whisper small',
  quality: 'Whisper turbo',
  extreme: 'Whisper large-v3',
}
const translationLabels = {
  local: 'FuguMT + OPUS-MT',
  'hy-mt3': 'Hy-MT3 1.8B Q4',
  'hy-mt3-7b': 'Hy-MT3 7B Q4',
}
const tools = [
  {
    operation: 'resegment',
    title: '智慧重新斷句',
    help: '依語音切點改善字幕分段',
    action: '重新斷句',
    icon: 'segment',
  },
  {
    operation: 'realign',
    title: '時間軸校準',
    help: '依既有時間戳修復對齊',
    action: '校準時間軸',
    icon: 'clock',
  },
  {
    operation: 'format',
    title: '標點與排版',
    help: '清理標點或最佳化換行',
    action: '選擇最佳化',
    icon: 'format',
  },
  {
    operation: 'entities',
    title: '人名辨識',
    help: '建立待確認的人物候選',
    action: '辨識人名',
    icon: 'people',
  },
]
function toolReason(operation) {
  if (operation === 'realign' && !management.value.realign_ready)
    return management.value.alignment_notice || '目前引擎不支援獨立對齊'
  if (operation === 'resegment' && !management.value.cache_ready)
    return management.value.cache_notice || '缺少辨識時間戳快取'
  return ''
}
function runTool(operation) {
  if (operation === 'format') formattingOpen.value = true
  else if (operation === 'entities') void act('POST', { operation: 'entities', mode: 'ja' })
  else void postprocess(operation)
}
function toggleAllTracks() {
  chosenLanguages.value = tracks.value.every((t) => chosenLanguages.value.includes(t.language))
    ? []
    : tracks.value.map((t) => t.language)
}
function chooseImport(file) {
  importCandidate.value = file || null
}
async function submitImport() {
  if (!importCandidate.value || active.value || busy.value) return
  const ok = await importFile({ target: { files: [importCandidate.value], value: '' } })
  if (ok) {
    importOpen.value = false
    importCandidate.value = null
  }
}
function openAdvanced(key) {
  tab.value = 'advanced'
  advancedOpen.value = key
}
async function runFormatting() {
  if (postDisabled.value || pendingFormatting.value) return
  formattingOpen.value = false
  const languages = [...chosenLanguages.value]
  const epoch = generation
  const both = formatting.value === 'both'
  const ok = await postprocess(both ? 'punctuate' : formatting.value)
  if (
    both &&
    ok &&
    generation === epoch &&
    job.value?.operation === 'punctuate' &&
    job.value.attempt
  ) {
    pendingFormatting.value = { attempt: job.value.attempt, languages, epoch }
  }
}

const outputOptions = [
  { value: 'ja', label: '日文' },
  { value: 'en', label: '英文' },
  { value: 'zh-TW', label: '繁中' },
]
const postDisabled = computed(
  () =>
    !engineReady.value ||
    active.value ||
    busy.value ||
    !chosenLanguages.value.length ||
    tracks.value.some((t) => chosenLanguages.value.includes(t.language) && t.protected)
)
function changeTab(event, key) {
  if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return
  event.preventDefault()
  const current = panelTabs.findIndex((t) => t.key === key)
  const index =
    event.key === 'Home'
      ? 0
      : event.key === 'End'
        ? 2
        : (current + (event.key === 'ArrowRight' ? 1 : 2)) % 3
  tab.value = panelTabs[index].key
  event.currentTarget.parentElement.querySelectorAll('[role=tab]')[index]?.focus()
}
function generationBody(operation = 'generate') {
  return {
    operation,
    mode: mode.value,
    languages: [...outputLanguages.value],
    quality: quality.value,
    translation: translation.value,
    context: contextEnabled.value,
    refine: mode.value !== 'ja' && translation.value !== 'local' && refine.value,
    rerecognize: rerecognize.value,
    segmentation: segmentation.value,
  }
}
function generateSubtitles() {
  return act('POST', generationBody())
}
function postprocess(operation) {
  confirmRegenerate.value = false
  const languages = [...chosenLanguages.value]
  const mode = languages.length === 1 ? { ja: 'ja', en: 'en', 'zh-TW': 'zh' }[languages[0]] : 'all'
  const body =
    operation === 'regenerate' || operation === 'retranslate'
      ? { ...generationBody(operation), mode, languages }
      : { operation, mode, languages, segmentation: segmentation.value }
  if (operation === 'retranslate' && management.value.translation_settings)
    Object.assign(body, management.value.translation_settings, { rerecognize: false })
  return act('POST', body)
}
function restoreLast() {
  return act('POST', {
    operation: 'restore',
    languages: management.value.restore_languages,
    mode: 'ja',
  })
}
function retryJob() {
  return act('POST', { ...job.value })
}

const segmentation = ref({
  enabled: true,
  line_chars: 18,
  max_lines: 2,
  max_seconds: 4.5,
  min_seconds: 0.8,
  chars_per_second: 9,
  pause_ms: 300,
  target_chars: 16,
  max_chars: 32,
})
const segmentationFields = [
  { key: 'target_chars', label: '單段目標字數', min: 8, max: 32, step: 1 },
  { key: 'max_chars', label: '單段字數上限目標', min: 16, max: 120, step: 1 },
  { key: 'line_chars', label: '每行目標字數', min: 8, max: 60, step: 1 },
  { key: 'max_lines', label: '最大行數目標', min: 1, max: 3, step: 1 },
  { key: 'max_seconds', label: '最長顯示秒數', min: 1, max: 20, step: 0.1 },
  { key: 'min_seconds', label: '最短顯示秒數', min: 0.1, max: 3, step: 0.1 },
  { key: 'chars_per_second', label: '目標字數／秒', min: 3, max: 30, step: 0.5 },
  { key: 'pause_ms', label: '停頓門檻（毫秒）', min: 100, max: 2000, step: 50 },
]
const preset = ref('fast')
const models = ref([])
const modelResources = ref(null)
const modelPanelOpen = ref(false)
const modelBusy = ref(false)
let modelTimer
const importLanguage = ref('zh-TW')
const busy = ref(false)
const error = ref('')
const input = ref(null)
let timer
let generation = 0
let controller
let stopped = false
const active = computed(() => activeSubtitleJob(job.value))

const options = computed(() => [
  { value: '', label: '關閉字幕' },
  ...tracks.value.map((track) => ({ value: track.language, label: track.label })),
])
const buttonClass =
  'rounded-lg border border-white/10 bg-bg-primary px-3 py-2 text-sm text-text-primary transition-colors duration-200 hover:bg-accent-primary/15 disabled:opacity-50'

watch(
  [pendingFormatting, job, busy],
  () => {
    const pending = pendingFormatting.value
    if (!pending || busy.value) return
    if (
      pending.epoch !== generation ||
      job.value?.attempt !== pending.attempt ||
      ['failed', 'cancelled', 'cancelling'].includes(job.value?.state)
    ) {
      pendingFormatting.value = null
      return
    }
    if (job.value?.state === 'done') {
      pendingFormatting.value = null
      void act('POST', {
        operation: 'reflow',
        mode:
          pending.languages.length === 1
            ? { ja: 'ja', en: 'en', 'zh-TW': 'zh' }[pending.languages[0]]
            : 'all',
        languages: pending.languages,
        segmentation: segmentation.value,
      })
    }
  },
  { flush: 'post' }
)

function showTrack() {
  selectSubtitle(props.video, selected.value)
}

function applyPreset() {
  const value = subtitlePresets[preset.value]
  if (!value) return
  quality.value = value.quality
  translation.value = value.translation
  contextEnabled.value = value.context
  refine.value = value.refine
  rerecognize.value = value.rerecognize
}

function customModel() {
  preset.value = 'custom'
  if (translation.value === 'local') refine.value = false
}

async function refreshModels() {
  clearTimeout(modelTimer)
  try {
    const data = await subtitleModelRequest('GET', undefined, controller?.signal)
    if (stopped) return
    models.value = data.models
    modelResources.value = data
    hyReady.value = data.models.some((item) => item.id === 'hy-mt3' && item.installed)
    hyLargeReady.value = data.models.some((item) => item.id === 'hy-mt3-7b' && item.installed)
  } catch (failure) {
    if (failure.name !== 'AbortError' && !stopped) error.value = failure.message
  }
  if (!stopped && modelPanelOpen.value) modelTimer = setTimeout(refreshModels, 3000)
}

async function prepareModel(item, cancel = false) {
  modelBusy.value = true
  try {
    await subtitleModelRequest(cancel ? 'DELETE' : 'POST', { model: item.id }, controller?.signal)
    await refreshModels()
  } catch (failure) {
    if (failure.name !== 'AbortError' && !stopped) error.value = failure.message
  } finally {
    modelBusy.value = false
  }
}

function toggleModels(event) {
  modelPanelOpen.value = event.target.open
  if (event.target.open) void refreshModels()
  else clearTimeout(modelTimer)
}

function gib(bytes) {
  return Number.isFinite(bytes) ? `${(bytes / 1024 ** 3).toFixed(1)} GB` : '—'
}
const modelStateLabels = {
  queued: '等待準備',
  running: '準備中',
  cancelling: '取消中',
  cancelled: '已取消',
  done: '準備完成',
  failed: '準備失敗',
}

async function refresh(epoch = generation) {
  clearTimeout(timer)
  try {
    const data = await subtitleRequest(
      props.target,
      'GET',
      undefined,
      controller?.signal,
      props.controlsOnly
    )
    if (stopped || epoch !== generation) return
    job.value = data.job
    void refreshEntities()
    management.value = data.management || {}
    if (!initialTab.value) {
      if (data.job) {
        quality.value = data.job.quality
        translation.value = data.job.translation
        contextEnabled.value = data.job.context
        refine.value = data.job.refine
        rerecognize.value = data.job.rerecognize
        if (data.job.segmentation)
          segmentation.value = { ...segmentation.value, ...data.job.segmentation }
        mode.value = data.job.mode
        if (
          data.job.languages?.length &&
          ['generate', 'regenerate', 'retranslate'].includes(data.job.operation)
        )
          outputLanguages.value = [...data.job.languages]
        preset.value =
          Object.entries(subtitlePresets).find(
            ([, value]) =>
              value.quality === quality.value &&
              value.translation === translation.value &&
              value.refine === refine.value &&
              value.rerecognize === rerecognize.value &&
              value.context === contextEnabled.value
          )?.[0] || 'custom'
      }
      tab.value = data.tracks.length ? 'manage' : 'generate'
      chosenLanguages.value = data.tracks.filter((t) => !t.protected).map((t) => t.language)
      initialTab.value = true
    } else
      chosenLanguages.value = chosenLanguages.value.filter((lang) =>
        data.tracks.some((t) => t.language === lang)
      )
    engineReady.value = data.engine_ready
    hyReady.value = data.hy_mt3_ready === true
    hyLargeReady.value = data.hy_mt3_7b_ready === true
    if (JSON.stringify(tracks.value) !== JSON.stringify(data.tracks)) {
      tracks.value = data.tracks
      if (!tracks.value.some((track) => track.language === selected.value)) selected.value = ''
      installSubtitleTracks(props.video, props.target, tracks.value, selected.value)
    }
    error.value = ''
  } catch (failure) {
    if (stopped || epoch !== generation || failure.name === 'AbortError') return
    error.value = failure.message
  }
  if (!stopped && epoch === generation) timer = setTimeout(() => void refresh(epoch), 3000)
}

async function act(method, body) {
  if (method === 'DELETE') pendingFormatting.value = null
  busy.value = true
  const epoch = generation
  try {
    const accepted = await subtitleRequest(props.target, method, body, controller?.signal)
    if (stopped || epoch !== generation) return
    if (method === 'POST' && accepted?.attempt && accepted.state) job.value = accepted
    await refresh(epoch)
    return true
  } catch (failure) {
    if (!stopped && epoch === generation && failure.name !== 'AbortError')
      error.value = failure.message
    return false
  } finally {
    if (epoch === generation) busy.value = false
  }
}

async function importFile(event) {
  const file = event.target.files?.[0]
  event.target.value = ''
  if (!file) return
  if (file.size > 32 * 1024 * 1024) {
    error.value = '字幕檔不可超過 32 MB'
    return
  }
  const body = new FormData()
  body.set('language', importLanguage.value)
  body.set('file', file)
  return act('PUT', body)
}

watch(
  () => [props.target, props.video],
  () => {
    controller?.abort()
    controller = new AbortController()
    generation += 1
    tracks.value = []
    initialTab.value = false
    importOpen.value = false
    dictionaryOpen.value = false
    formattingOpen.value = false
    importCandidate.value = null
    advancedOpen.value = ''
    pendingFormatting.value = null
    entityBook.value = { revision: 0, characters: [], excluded: [] }
    savedEntityBook.value = { revision: 0, characters: [], excluded: [] }
    confirmDiscardEntities.value = false
    entityDirty.value = false
    entityBusy.value = false
    entityError.value = ''
    try {
      entityMode.value = localStorage.getItem('nassav-subtitle-entity-mode') || 'off'
    } catch {
      entityMode.value = 'off'
    }
    syncEntities()
    chosenLanguages.value = []
    management.value = {}
    job.value = null
    selected.value = ''
    busy.value = false
    engineReady.value = false
    installSubtitleTracks(props.video, props.target, [])
    void refresh()
  },
  { immediate: true }
)
onBeforeUnmount(() => {
  releaseSubtitleRendering(props.video)
  stopped = true
  controller?.abort()
  clearTimeout(timer)
  clearTimeout(modelTimer)
  for (const node of props.video.querySelectorAll('track[data-nassav-subtitle]')) node.remove()
})
</script>

<template>
  <div v-if="controlsOnly" class="flex flex-col gap-2" aria-label="劇院字幕">
    <div class="flex min-w-0 flex-col gap-2 text-sm">
      <span>字幕</span>
      <SubtitleCarouselSelector v-model="selected" :options="options" @change="showTrack" />
    </div>
  </div>
  <details v-else class="subtitle-panel">
    <summary class="subtitle-summary">
      字幕 <span>{{ tracks.length }} 種語言</span>
    </summary>
    <div class="subtitle-body">
      <div class="subtitle-navigation" role="tablist" aria-label="字幕功能">
        <button
          v-for="item in panelTabs"
          :id="`subtitle-tab-${item.key}`"
          :key="item.key"
          type="button"
          role="tab"
          :aria-selected="tab === item.key"
          :aria-controls="`subtitle-view-${item.key}`"
          :tabindex="tab === item.key ? 0 : -1"
          @click="tab = item.key"
          @keydown="changeTab($event, item.key)"
        >
          <SubtitleIcon :name="item.key" />{{ item.label }}
        </button>
      </div>
      <div class="subtitle-workspace">
        <main class="subtitle-main">
          <section
            v-show="tab === 'manage'"
            id="subtitle-view-manage"
            role="tabpanel"
            aria-labelledby="subtitle-tab-manage"
            class="subtitle-section"
          >
            <div class="subtitle-display">
              <div>
                <h3>字幕顯示</h3>
                <p>播放器目前使用的字幕</p>
              </div>
              <CustomSelect
                v-model="selected"
                size="sm"
                :options="options"
                aria-label="顯示語言"
                @change="showTrack"
              />
            </div>
            <div class="subtitle-section-heading">
              <h3>已有字幕</h3>
              <span>{{ tracks.length }} 種語言</span>
              <button
                v-if="tracks.length"
                type="button"
                :class="buttonClass"
                :disabled="active || busy"
                @click="toggleAllTracks"
              >
                {{
                  tracks.every((t) => chosenLanguages.includes(t.language)) ? '取消全選' : '全選'
                }}
              </button>
            </div>
            <div v-if="!tracks.length" class="subtitle-empty">
              <p>尚無字幕</p>
              <p class="subtitle-help">生成本機字幕，或匯入已有的 UTF-8 SRT。</p>
              <div class="subtitle-actions">
                <button type="button" :class="buttonClass" @click="tab = 'generate'">
                  生成字幕</button
                ><button type="button" :class="buttonClass" @click="importOpen = true">
                  匯入 SRT
                </button>
              </div>
            </div>
            <div v-else class="subtitle-track-list">
              <label
                v-for="track in tracks"
                :key="track.language"
                class="subtitle-track"
                :class="{ 'is-playing': selected === track.language }"
              >
                <input
                  v-model="chosenLanguages"
                  type="checkbox"
                  :value="track.language"
                  :disabled="active || busy"
                />
                <strong>{{ track.label }}</strong
                ><span class="subtitle-help"
                  >{{ track.source || '來源待確認' }} · {{ track.file_status || '可讀取'
                  }}<span v-if="track.protected"> · 版本不一致，請修復版本紀錄</span></span
                >
                <span v-if="selected === track.language" class="subtitle-playing">播放中</span>
              </label>
            </div>
            <template v-if="tracks.length">
              <details class="subtitle-help">
                <summary>字幕版本紀錄</summary>
                <div v-for="(revisions, language) in management.versions || {}" :key="language">
                  <strong>{{ language }}</strong>
                  <div
                    v-for="revision in revisions"
                    :key="revision.revision"
                    class="flex items-center gap-3 py-2"
                  >
                    <span
                      >V{{ revision.revision }} · {{ revision.operation }} ·
                      {{ revision.origin }}</span
                    >
                    <span v-if="revision.revision === revisions.at(-1).revision">目前版本</span>
                    <button
                      v-else
                      class="subtitle-version-action subtitle-version-restore"
                      title="恢復此版本"
                      aria-label="恢復此版本"
                      :disabled="active || busy"
                      @click="
                        act('POST', {
                          operation: 'restore_revision',
                          language,
                          revision: revision.revision,
                          expected_revision: revisions.at(-1).revision,
                        })
                      "
                    >
                      <SubtitleIcon name="restore" />
                    </button>
                    <button
                      v-if="revision.revision !== revisions.at(-1).revision"
                      class="subtitle-version-action subtitle-version-delete"
                      title="刪除此版本"
                      aria-label="刪除此版本"
                      :disabled="active || busy"
                      @click="
                        pendingVersionDelete = {
                          operation: 'delete_revision',
                          language,
                          revision: revision.revision,
                          expected_revision: revisions.at(-1).revision,
                        }
                      "
                    >
                      <SubtitleIcon name="trash" />
                    </button>
                  </div>
                </div>
              </details>
              <button
                type="button"
                class="subtitle-button"
                :disabled="active || busy"
                @click="act('POST', { operation: 'repair_versions' })"
              >
                修復版本紀錄（先備份）
              </button>
              <div class="subtitle-section-heading">
                <h3>字幕最佳化</h3>
                <span>已選取 {{ chosenLanguages.length }} 種語言</span>
              </div>
              <div class="subtitle-tools">
                <button
                  v-for="tool in tools"
                  :key="tool.operation"
                  type="button"
                  class="subtitle-tool"
                  :disabled="postDisabled || !!toolReason(tool.operation)"
                  :aria-label="
                    tool.title +
                    (toolReason(tool.operation) ? '：' + toolReason(tool.operation) : '')
                  "
                  @click="runTool(tool.operation)"
                >
                  <span class="subtitle-tool-title"
                    ><SubtitleIcon :name="tool.icon" />{{ tool.title }}</span
                  >
                  <span class="subtitle-help">{{ toolReason(tool.operation) || tool.help }}</span>
                </button>
              </div>
              <p
                v-if="
                  chosenLanguages.some(
                    (language) => tracks.find((t) => t.language === language)?.protected
                  )
                "
                class="subtitle-help"
              >
                選取內容包含受保護字幕，請取消勾選後執行後製。
              </p>
              <button
                type="button"
                class="subtitle-dictionary-entry"
                @click="dictionaryOpen = true"
              >
                <SubtitleIcon name="people" /><strong>人物詞庫</strong
                ><span
                  >{{ confirmedCount }} 位已確認 ·
                  {{ entityBook.characters.length - confirmedCount }} 位待確認</span
                >
              </button>
              <details class="subtitle-models">
                <summary>更多操作</summary>
                <div class="subtitle-actions">
                  <button
                    type="button"
                    :class="buttonClass"
                    :disabled="postDisabled || chosenLanguages.includes('ja')"
                    @click="postprocess('retranslate')"
                  >
                    重新翻譯
                  </button>
                  <button
                    type="button"
                    :class="buttonClass"
                    :disabled="postDisabled"
                    @click="confirmRegenerate = true"
                  >
                    完整重新生成
                  </button>
                  <button
                    type="button"
                    :class="buttonClass"
                    :disabled="postDisabled || !management.realign_ready"
                    @click="postprocess('optimize')"
                  >
                    智慧斷句與時間軸校準
                  </button>
                  <button
                    type="button"
                    :class="buttonClass"
                    :disabled="active || busy || !management.restore_languages?.length"
                    @click="restoreLast"
                  >
                    還原上次後製
                  </button>
                </div>
                <p class="subtitle-help">
                  {{ management.cache_notice }} {{ management.alignment_notice }}
                </p>
              </details>
            </template>
          </section>
          <section
            v-show="tab === 'generate'"
            id="subtitle-view-generate"
            role="tabpanel"
            aria-labelledby="subtitle-tab-generate"
            class="subtitle-section"
          >
            <h3>AI 字幕生成</h3>
            <p class="subtitle-help">本機辨識與翻譯</p>
            <fieldset class="subtitle-options">
              <legend>輸出語言（可多選）</legend>
              <label
                v-for="option in outputOptions"
                :key="option.value"
                :class="{ 'is-selected': outputLanguages.includes(option.value) }"
                ><input
                  v-model="outputLanguages"
                  type="checkbox"
                  :value="option.value"
                  :disabled="active || busy"
                />{{ option.label }}</label
              >
            </fieldset>
            <fieldset class="subtitle-quality">
              <legend>生成品質</legend>
              <label
                v-for="option in qualityOptions"
                :key="option.value"
                :class="{ 'is-selected': preset === option.value, 'is-disabled': option.disabled }"
                ><input
                  v-model="preset"
                  type="radio"
                  :value="option.value"
                  :disabled="active || busy || option.disabled"
                  @change="applyPreset"
                /><strong>{{ option.label }}</strong
                ><span class="subtitle-help">{{
                  option.disabled ? '請先準備翻譯模型' : option.help
                }}</span></label
              >
            </fieldset>
            <p v-if="preset === 'custom'" class="subtitle-help">目前使用自訂配置</p>
            <dl class="subtitle-model-summary">
              <div>
                <dt>目前辨識模型</dt>
                <dd>{{ recognitionLabels[quality] }}</dd>
              </div>
              <div v-if="mode !== 'ja'">
                <dt>目前翻譯模型</dt>
                <dd>{{ translationLabels[translation] }}</dd>
              </div>
              <div>
                <dt>智慧斷句</dt>
                <dd>{{ segmentation.enabled ? '已啟用' : '已關閉' }}</dd>
              </div>
            </dl>
            <p v-if="!engineReady" class="subtitle-help">字幕引擎尚未就緒，請確認本機引擎設定。</p>
            <div class="subtitle-generate-actions">
              <button
                type="button"
                class="subtitle-generate subtitle-button"
                :disabled="!engineReady || active || busy || !outputLanguages.length"
                @click="generateSubtitles"
              >
                {{ busy ? '送出中…' : '生成本機字幕' }}
              </button>
              <button type="button" :class="buttonClass" @click="openAdvanced('asr')">
                自訂模型與參數
              </button>
            </div>
          </section>
          <section
            v-show="tab === 'advanced'"
            id="subtitle-view-advanced"
            role="tabpanel"
            aria-labelledby="subtitle-tab-advanced"
            class="subtitle-section"
          >
            <h3>進階設定</h3>
            <details class="subtitle-accordion" :open="advancedOpen === 'asr'">
              <summary @click.prevent="advancedOpen = advancedOpen === 'asr' ? '' : 'asr'">
                <strong>語音辨識</strong><span>辨識模型、局部重辨識</span>
              </summary>
              <div class="subtitle-accordion-body">
                <label class="subtitle-field"
                  ><span>辨識模型</span>
                  <CustomSelect
                    v-model="quality"
                    @change="customModel"
                    size="sm"
                    full-width
                    aria-label="語音辨識品質"
                    :disabled="active || busy"
                    :options="[
                      { value: 'auto', label: '自動 · ReazonSpeech' },
                      { value: 'fast', label: '快速 · Whisper base' },
                      { value: 'balanced', label: '均衡 · Whisper small' },
                      { value: 'quality', label: '高品質 · Whisper turbo' },
                      { value: 'extreme', label: '完整 · Whisper large-v3' },
                    ]"
                  />
                </label>
                <label class="subtitle-context">
                  <input
                    v-model="rerecognize"
                    type="checkbox"
                    :disabled="active || busy"
                    @change="preset = 'custom'"
                  />
                  局部重辨識重複／異常字幕（使用完整 large-v3）
                </label>
                <p v-if="rerecognize" class="subtitle-help">
                  依重複與文字密度規則選段，每次最多 12 段、每段 30
                  秒；手動日文字幕會保留。首次需下載約 1.1 GB 模型。
                </p>
              </div>
            </details>
            <details class="subtitle-accordion" :open="advancedOpen === 'translation'">
              <summary
                @click.prevent="advancedOpen = advancedOpen === 'translation' ? '' : 'translation'"
              >
                <strong>AI 翻譯</strong><span>翻譯模型、上下文與校正</span>
              </summary>
              <div class="subtitle-accordion-body">
                <label class="subtitle-field">
                  <span>字幕翻譯模型</span>
                  <CustomSelect
                    v-model="translation"
                    @change="customModel"
                    size="sm"
                    full-width
                    aria-label="字幕翻譯模型"
                    :disabled="active || busy || mode === 'ja'"
                    :options="[
                      { value: 'local', label: '低資源 · FuguMT + OPUS-MT' },
                      { value: 'hy-mt3', label: '直譯 · Hy-MT3 1.8B Q4', disabled: !hyReady },
                      { value: 'hy-mt3-7b', label: '直譯 · Hy-MT3 7B Q4', disabled: !hyLargeReady },
                    ]"
                  />
                </label>
                <label v-if="translation !== 'local' && mode !== 'ja'" class="subtitle-context">
                  <input
                    v-model="contextEnabled"
                    type="checkbox"
                    :disabled="active || busy"
                    @change="preset = 'custom'"
                  />
                  上下文感知翻譯（參考相鄰對白，保留原始時間軸）
                </label>
                <label v-if="translation !== 'local' && mode !== 'ja'" class="subtitle-context">
                  <input
                    v-model="refine"
                    type="checkbox"
                    :disabled="active || busy"
                    @change="preset = 'custom'"
                  />
                  翻譯二次校正（增加推論時間）
                </label>
              </div>
            </details>
            <details class="subtitle-accordion" :open="advancedOpen === 'segmentation'">
              <summary
                @click.prevent="
                  advancedOpen = advancedOpen === 'segmentation' ? '' : 'segmentation'
                "
              >
                <strong>智慧斷句</strong><span>字幕長度、停頓與閱讀速度</span>
              </summary>
              <div class="subtitle-accordion-body">
                <div class="flex flex-col gap-3 pt-3">
                  <label class="subtitle-context">
                    <input
                      v-model="segmentation.enabled"
                      type="checkbox"
                      :disabled="active || busy"
                    />
                    依語音時間戳智慧分段
                  </label>
                  <div class="subtitle-fields">
                    <label
                      v-for="field in segmentationFields"
                      :key="field.key"
                      class="subtitle-field"
                    >
                      <span>{{ field.label }}</span>
                      <input
                        v-model.number="segmentation[field.key]"
                        type="number"
                        :min="field.min"
                        :max="field.max"
                        :step="field.step"
                        :disabled="active || busy || !segmentation.enabled"
                        class="rounded-lg border border-white/10 bg-bg-primary px-3 py-2 text-sm text-text-primary"
                      />
                    </label>
                  </div>
                  <p class="subtitle-help">
                    以上為軟性目標；無可靠切點時保留語音區間，不按字數平均分配時間。模型時間戳仍可能有誤差。
                  </p>
                </div>
              </div>
            </details>
            <details class="subtitle-accordion" :open="advancedOpen === 'format'">
              <summary @click.prevent="advancedOpen = advancedOpen === 'format' ? '' : 'format'">
                <strong>標點與排版</strong><span>標點清理及語意換行</span>
              </summary>
              <div class="subtitle-accordion-body">
                <p class="subtitle-help">處理已選字幕，保留原始時間戳。無須重新辨識或翻譯。</p>
                <button
                  type="button"
                  :class="buttonClass"
                  :disabled="!tracks.length || postDisabled"
                  @click="formattingOpen = true"
                >
                  選擇標點與排版操作
                </button>
              </div>
            </details>
            <details class="subtitle-accordion" :open="advancedOpen === 'entities'">
              <summary
                @click.prevent="advancedOpen = advancedOpen === 'entities' ? '' : 'entities'"
              >
                <strong>人名辨識</strong><span>候選人名及色彩標註</span>
              </summary>
              <div class="subtitle-accordion-body">
                <p class="subtitle-help">人名辨識為獨立任務，確認人物後才會著色。</p>
                <button type="button" :class="buttonClass" @click="dictionaryOpen = true">
                  開啟人物詞庫
                </button>
              </div>
            </details>
            <details
              class="subtitle-accordion"
              :open="advancedOpen === 'models'"
              @toggle="toggleModels"
            >
              <summary @click.prevent="advancedOpen = advancedOpen === 'models' ? '' : 'models'">
                <strong>模型與資源管理</strong><span>模型下載、硬體及儲存空間</span>
              </summary>
              <div class="subtitle-accordion-body">
                <p class="subtitle-help" v-if="modelResources">
                  CPU 邏輯核心 {{ modelResources.cpu_threads }} · 可用磁碟
                  {{ gib(modelResources.disk_free_bytes) }}。Ollama 自動選擇
                  GPU／CPU；完成後約一分鐘釋放模型。
                </p>
                <div v-for="item in models" :key="item.id" class="subtitle-model-row">
                  <div>
                    <strong>{{ item.label }}</strong>
                    <p class="subtitle-help">
                      {{ item.installed ? '已安裝（啟用時校驗）' : '尚未安裝' }} ·
                      {{ gib(item.bytes)
                      }}<span v-if="item.loaded"> · GPU 占用 {{ gib(item.vram_bytes) }}</span>
                    </p>
                    <p class="subtitle-help">
                      {{ item.version
                      }}<span v-if="item.digest"> · {{ item.digest.slice(0, 12) }}</span>
                    </p>
                    <p v-if="item.job" class="subtitle-help">
                      {{ modelStateLabels[item.job.state] || item.job.state
                      }}<span v-if="activeSubtitleJob(item.job) && item.job.progress != null">
                        · {{ item.job.progress }}%</span
                      >
                    </p>
                    <p v-if="item.job?.error" class="text-sm text-accent-danger">
                      {{ item.job.error }}
                    </p>
                  </div>
                  <button
                    type="button"
                    :class="buttonClass"
                    :disabled="modelBusy || item.job?.state === 'cancelling'"
                    @click="prepareModel(item, activeSubtitleJob(item.job))"
                  >
                    {{
                      activeSubtitleJob(item.job)
                        ? '取消準備'
                        : item.installed
                          ? '校驗／準備'
                          : '下載／準備'
                    }}
                  </button>
                </div>
              </div>
            </details>
            <details class="subtitle-accordion" :open="advancedOpen === 'cache'">
              <summary @click.prevent="advancedOpen = advancedOpen === 'cache' ? '' : 'cache'">
                <strong>時間軸與快取</strong><span>原始辨識、對齊與版本資料</span>
              </summary>
              <div class="subtitle-accordion-body">
                <p class="subtitle-help">
                  {{ management.cache_notice }}。{{
                    management.alignment_notice
                  }}。後製會保留可還原版本，不會清除原始辨識或翻譯快取。
                </p>
              </div>
            </details>
          </section>
        </main>
        <aside class="subtitle-sidebar" aria-label="字幕快速操作與任務">
          <div class="subtitle-section">
            <h3>快速操作</h3>
            <button
              type="button"
              class="subtitle-button subtitle-primary-action"
              @click="tab = 'generate'"
            >
              <SubtitleIcon name="generate" />生成字幕</button
            ><button
              type="button"
              :class="buttonClass"
              :disabled="active || busy"
              @click="importOpen = true"
            >
              <SubtitleIcon name="import" />匯入 SRT</button
            ><button
              type="button"
              class="subtitle-button subtitle-refresh"
              :disabled="busy"
              @click="refresh()"
            >
              <SubtitleIcon name="refresh" />重新整理
            </button>
          </div>
          <SubtitleTaskStatus :job="job" :busy="busy" @cancel="act('DELETE')" @retry="retryJob" />
          <p v-if="error" class="text-sm text-accent-danger" role="alert">{{ error }}</p>
        </aside>
      </div>
      <SubtitleDialog
        :show="dictionaryOpen"
        title="人物詞庫"
        wide
        :close-disabled="entityBusy"
        @update:show="requestDictionaryClose"
      >
        <SubtitleCharacterDictionary
          :key="target"
          :book="entityBook"
          :video="video"
          :mode="entityMode"
          :busy="entityBusy || active || busy"
          :dirty="entityDirty"
          :error="entityError"
          @update:book="updateEntityBook"
          @update:mode="changeEntityMode"
          @save="saveEntities"
        />
      </SubtitleDialog>
      <SubtitleDialog v-model:show="confirmDiscardEntities" title="尚未儲存人物詞庫">
        <p>尚有未儲存的新增、修改、合併、刪除或排除變更。要捨棄修改並關閉嗎？</p>
        <div class="subtitle-actions">
          <button type="button" class="subtitle-button" @click="confirmDiscardEntities = false">
            繼續編輯</button
          ><button type="button" class="subtitle-button" @click="discardEntityDraft">
            捨棄修改並關閉
          </button>
        </div>
      </SubtitleDialog>
      <SubtitleDialog v-model:show="formattingOpen" title="標點與排版最佳化">
        <p class="subtitle-help">處理已選字幕，保留文字內容與原始時間戳，不重新辨識或翻譯。</p>
        <label class="subtitle-context"
          ><input v-model="formatting" type="radio" value="punctuate" />僅清理標點</label
        >
        <label class="subtitle-context"
          ><input v-model="formatting" type="radio" value="reflow" />僅最佳化字幕換行</label
        >
        <label class="subtitle-context"
          ><input v-model="formatting" type="radio" value="both" />同時執行</label
        >
        <p class="subtitle-help">
          同時執行會先清理標點，成功後才接續換行；失敗或取消會停止後續處理。
        </p>
        <button type="button" :class="buttonClass" :disabled="postDisabled" @click="runFormatting">
          開始最佳化
        </button>
      </SubtitleDialog>
      <SubtitleDialog v-model:show="importOpen" title="匯入 SRT">
        <label class="subtitle-field"
          ><span>字幕語言</span
          ><CustomSelect
            v-model="importLanguage"
            :disabled="active || busy"
            :options="subtitleLanguages"
            aria-label="匯入字幕語言"
        /></label>
        <label
          class="subtitle-drop"
          @dragover.prevent
          @drop.prevent="chooseImport($event.dataTransfer.files[0])"
          ><span>選擇或拖放 SRT 檔案</span
          ><input
            ref="input"
            type="file"
            accept=".srt"
            :disabled="active || busy"
            aria-label="選擇 SRT 字幕"
            @change="chooseImport($event.target.files[0])"
        /></label>
        <p v-if="importCandidate" class="subtitle-help">{{ importCandidate.name }}</p>
        <p class="subtitle-help">支援 UTF-8 SRT（最多 32 MB），已有相同語言時保留原檔。</p>
        <p v-if="error" class="text-accent-danger" role="alert">{{ error }}</p>
        <button
          type="button"
          :class="buttonClass"
          :disabled="!importCandidate || active || busy"
          @click="submitImport"
        >
          {{ busy ? '匯入中…' : '確認匯入' }}
        </button>
      </SubtitleDialog>
      <ConfirmDialog
        v-model:show="confirmRegenerate"
        title="完整重新生成"
        message="將重新辨識並翻譯所選語言；手動字幕仍受保護。確定執行？"
        @confirm="postprocess('regenerate')"
      />
      <ConfirmDialog
        :show="Boolean(pendingVersionDelete)"
        title="刪除歷史字幕版本"
        message="確定永久刪除此歷史版本？刪除後無法再復原此版本；目前字幕不受影響。"
        type="danger"
        confirm-text="刪除版本"
        @confirm="deleteVersion"
        @cancel="pendingVersionDelete = null"
        @update:show="
          (value) => {
            if (!value) pendingVersionDelete = null
          }
        "
      />
    </div>
  </details>
</template>

<style src="../styles/subtitles.css"></style>
<style src="../styles/subtitle-center.css"></style>

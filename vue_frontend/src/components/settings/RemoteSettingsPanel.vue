<script setup>
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import QrCodeDialog from '../QrCodeDialog.vue'
import RemoteGuideImage from './RemoteGuideImage.vue'
import { remoteSteps, troubleshooting } from '../../transport/remote-guide.js'
import {
  desktopRemoteBridge,
  remoteSettingsRequest,
  remoteStatusLabel,
} from '../../transport/remote-settings-api.js'

const available = Boolean(desktopRemoteBridge()?.remote)
const tab = ref('overview')
const tabs = [
  { value: 'overview', label: '總覽' },
  { value: 'wizard', label: '首次設定精靈' },
  { value: 'settings', label: '服務設定' },
  { value: 'devices', label: '裝置管理' },
  { value: 'diagnostics', label: '連線診斷' },
  { value: 'help', label: '使用說明與疑難排解' },
]
const snapshot = ref(null)
const configuration = ref({
  signalingOrigin: '',
  appOrigin: '',
  workerName: 'nyxia-remote-signal',
  pagesProject: 'nyxia-library',
  agentPort: 9785,
  autoStart: false,
  keepInTray: false,
  restartOnFailure: false,
  turnEnabled: false,
})
const secrets = ref({ adminToken: '', turnKeyId: '', turnKeyToken: '' })
const step = ref(0)
const guide = computed(() => remoteSteps[step.value])
const busy = ref(false)
const error = ref('')
const notice = ref('')
const checks = ref([])
const probes = ref([])
const plan = ref(null)
const invitation = ref('')
const invitationExpiry = ref('')
const qr = ref(false)
const diagnostics = ref(null)
const transferSamples = ref([])
function receiveDiagnostics(result) {
  diagnostics.value = result
  const peers = result?.peers || []
  if (
    !peers.length ||
    peers.some((item) => item.sendBytesPerSecond == null || item.receiveBytesPerSecond == null)
  )
    return
  transferSamples.value = [
    ...transferSamples.value,
    peers.reduce((sum, item) => sum + item.sendBytesPerSecond + item.receiveBytesPerSecond, 0),
  ].slice(-60)
}
const transferPoints = computed(() => {
  const data = transferSamples.value
  const maximum = Math.max(1, ...data)
  return data
    .map(
      (value, index) =>
        `${10 + (index * 580) / Math.max(1, data.length - 1)},${110 - (value * 100) / maximum}`
    )
    .join(' ')
})
const deviceNames = ref({})
const attestations = ref({}) // Explicit human notes only; never labeled automated verification.
const online = computed(() => snapshot.value?.phase === 'online')
const configured = computed(() =>
  Boolean(
    snapshot.value?.settings.signalingOrigin &&
    snapshot.value?.settings.appOrigin &&
    snapshot.value?.settings.hasAdminToken
  )
)
const helpSearch = ref('')
const helpItems = computed(() =>
  troubleshooting.filter((item) =>
    item.join(' ').toLowerCase().includes(helpSearch.value.toLowerCase())
  )
)
const dirty = computed(() =>
  Boolean(
    snapshot.value &&
    (Object.keys(configuration.value).some(
      (key) => configuration.value[key] !== snapshot.value.settings[key]
    ) ||
      Object.values(secrets.value).some(Boolean))
  )
)
function discardChanges() {
  configuration.value = { ...snapshot.value.settings }
  secrets.value = { adminToken: '', turnKeyId: '', turnKeyToken: '' }
}
let timer
let themeObserver
let layoutObserver

async function refresh() {
  snapshot.value = await remoteSettingsRequest('status')
}
async function run(action, payload = {}) {
  if (busy.value) return
  busy.value = true
  error.value = ''
  notice.value = ''
  try {
    const result = await remoteSettingsRequest(action, payload)
    if (action === 'environment') checks.value = result
    else if (action === 'probe') probes.value = result
    else if (action === 'preview') plan.value = result
    else if (action === 'diagnostics') receiveDiagnostics(result)
    else if (action === 'invite') {
      invitation.value = result.link
      invitationExpiry.value = new Date(result.expires).toLocaleTimeString()
      qr.value = true
    } else if (action === 'save' || action === 'generate-key') {
      configuration.value = { ...result }
      secrets.value = { adminToken: '', turnKeyId: '', turnKeyToken: '' }
      plan.value = null
      notice.value = '設定已儲存；服務尚未因此自動啟用。'
    } else if (action === 'deploy') {
      if (!result.success) error.value = '部署程序未成功，請查看下方實際回應與此步驟的排解說明。'
      else notice.value = '此程序已完成；請繼續執行服務驗證，尚未認定手機跨網路播放已通過。'
      await refresh()
      configuration.value = { ...snapshot.value.settings }
      if (snapshot.value.planId !== plan.value?.id) plan.value = null
    }
    await refresh()
    return result
  } catch (reason) {
    error.value = reason.message || '操作失敗，請查看疑難排解'
  } finally {
    busy.value = false
  }
}
async function publish(action) {
  if (!plan.value && !['login', 'account'].includes(action)) {
    error.value = '請先產生並檢閱發布預覽，再執行此操作。'
    return
  }
  await run('deploy', { action, planId: plan.value?.id })
}
async function stopService() {
  try {
    await remoteSettingsRequest('stop')
    await refresh()
  } catch (reason) {
    error.value = reason.message
  }
}
async function cancelJob() {
  await remoteSettingsRequest('cancel-job')
  await refresh()
}
async function copy(text) {
  try {
    await navigator.clipboard.writeText(text)
    notice.value = '已複製命令，請先替換尖括號中的範例值。'
  } catch {
    error.value = '無法自動複製，請選取命令後手動複製。'
  }
}
const bytes = (value) => (value == null ? '未取得' : `${(value / 1024 / 1024).toFixed(2)} MiB`)
const speed = (value) =>
  value == null ? '需第二次取樣' : `${((value * 8) / 1000000).toFixed(2)} Mbps`
onMounted(() => {
  if (available) {
    void refresh()
      .then(() => {
        configuration.value = { ...snapshot.value.settings }
      })
      .catch((reason) => {
        error.value = reason.message
      })
    timer = setInterval(() => {
      void refresh()
        .then(() => {
          if (
            tab.value === 'diagnostics' &&
            document.visibilityState === 'visible' &&
            online.value &&
            !busy.value
          )
            return remoteSettingsRequest('diagnostics').then((result) => {
              receiveDiagnostics(result)
            })
        })
        .catch(() => {})
    }, 3000)
  }
  try {
    if (window.parent === window) return
    document.body.classList.add('remote-embedded')
    const panel = document.querySelector('.remote-settings')
    if (panel && window.frameElement) {
      layoutObserver = new ResizeObserver(() => {
        window.frameElement.style.minHeight = '0'
        window.frameElement.style.height = `${Math.ceil(panel.scrollHeight)}px`
      })
      layoutObserver.observe(panel)
    }
    const sync = () => {
      const style = window.parent.getComputedStyle(window.parent.document.body)
      for (const name of [
        '--bg-primary',
        '--bg-secondary',
        '--text-primary',
        '--text-secondary',
        '--text-muted',
        '--accent-primary',
        '--accent-secondary',
        '--accent-tertiary',
        '--accent-danger',
        '--border-color',
      ]) {
        const value = style.getPropertyValue(name).trim()
        if (value) document.body.style.setProperty(name, value)
      }
      document.body.style.fontFamily = style.fontFamily
      document.body.classList.toggle(
        'light-mode',
        window.parent.document.body.classList.contains('light-mode')
      )
    }
    sync()
    themeObserver = new MutationObserver(sync)
    themeObserver.observe(window.parent.document.body, {
      attributes: true,
      attributeFilter: ['class', 'style'],
    })
  } catch {
    /* An untrusted parent cannot control desktop settings. */
  }
})
onBeforeUnmount(() => {
  clearInterval(timer)
  themeObserver?.disconnect()
  layoutObserver?.disconnect()
})
</script>

<template>
  <section class="remote-settings text-primary space-y-5">
    <header class="space-y-2">
      <div class="flex items-center gap-3">
        <svg
          class="w-6 h-6 text-accent-primary"
          fill="none"
          stroke="currentColor"
          viewBox="0 0 24 24"
          aria-hidden="true"
        >
          <path stroke-width="1.8" d="M8 4h8v6H8zM4 17h4v4H4zm12 0h4v4h-4zM12 10v4M6 17v-3h12v3" />
        </svg>
        <h2 class="text-xl font-semibold">遠端存取</h2>
      </div>
      <p class="text-secondary">Nyxia Remote Access · 首次部署完成後，日常從這裡啟停與配對。</p>
    </header>
    <p v-if="!available" class="bg-secondary rounded-lg p-4 text-secondary">
      請使用更新後的 Nyxia
      桌面版管理遠端服務。這個網頁仍提供完整的設定與使用教學；手機請使用原配對頁。
    </p>
    <p v-if="error" role="alert" class="text-accent-danger break-words">{{ error }}</p>
    <p v-if="notice" role="status" class="text-secondary">{{ notice }}</p>
    <nav class="remote-tabs" aria-label="遠端存取功能分類">
      <button
        v-for="item in tabs"
        :key="item.value"
        :aria-current="tab === item.value ? 'page' : undefined"
        @click="tab = item.value"
      >
        {{ item.label }}
      </button>
    </nav>

    <template v-if="tab === 'overview'">
      <div class="remote-hero">
        <svg
          class="w-24 h-16 text-accent-primary"
          viewBox="0 0 120 64"
          fill="none"
          stroke="currentColor"
          stroke-width="2"
          aria-hidden="true"
        >
          <rect x="4" y="8" width="40" height="30" rx="4" />
          <path d="M24 38v10m-12 0h24M51 25h24" stroke-dasharray="4 4" />
          <rect x="84" y="6" width="24" height="44" rx="5" />
          <path d="M92 43h8" />
        </svg>
        <h3>{{ configured ? remoteStatusLabel(snapshot?.phase) : '尚未完成遠端存取設定' }}</h3>
        <p class="text-secondary">
          {{
            configured
              ? '由這台電腦管理你的加密遠端連線。'
              : '完成首次部署，即可安全地從手機連回此電腦。'
          }}
        </p>
        <button v-if="!configured" class="bg-accent-primary" @click="tab = 'wizard'">
          開始設定
        </button>
        <button v-if="snapshot?.phase === 'error'" @click="tab = 'diagnostics'">
          查看連線診斷
        </button>
      </div>
      <div class="grid sm:grid-cols-2 gap-3">
        <article class="bg-secondary rounded-lg p-4">
          <p class="text-muted">服務狀態</p>
          <p role="status">{{ remoteStatusLabel(snapshot?.phase) }}</p>
        </article>
        <article class="bg-secondary rounded-lg p-4">
          <p class="text-muted">信令服務</p>
          <p class="break-all">{{ snapshot?.settings.signalingOrigin || '尚未設定' }}</p>
        </article>
        <article class="bg-secondary rounded-lg p-4">
          <p class="text-muted">連線策略</p>
          <p>
            P2P 優先 · TURN {{ snapshot?.settings.turnEnabled ? '已選用，需另驗證' : '未啟用' }}
          </p>
        </article>
        <article class="bg-secondary rounded-lg p-4">
          <p class="text-muted">已配對／實際連線</p>
          <p>
            {{ snapshot?.devices.devices.length ?? '未取得' }} /
            {{
              diagnostics?.peers.filter((item) => item.dataChannelState === 'open').length ??
              '請開啟診斷取樣'
            }}
          </p>
        </article>
      </div>
      <div class="flex flex-wrap gap-3">
        <button
          :disabled="!available || busy || online || !configured || snapshot?.phase === 'starting'"
          class="bg-accent-primary text-primary px-4 py-2 rounded-lg transition-colors duration-200 hover:bg-opacity-80 disabled:opacity-50"
          @click="run('start')"
        >
          啟用遠端存取
        </button>
        <button
          :disabled="!available || snapshot?.phase === 'stopped'"
          class="bg-secondary border border-white/10 px-4 py-2 rounded-lg transition-colors duration-200 hover:bg-opacity-80 disabled:opacity-50"
          @click="stopService"
        >
          停止
        </button>
        <button
          :disabled="!available || busy || !online"
          class="bg-secondary border border-white/10 px-4 py-2 rounded-lg transition-colors duration-200 hover:bg-opacity-80 disabled:opacity-50"
          @click="run('restart')"
        >
          重新啟動
        </button>
        <button class="text-accent-primary px-4 py-2 rounded-lg" @click="tab = 'wizard'">
          首次設定精靈
        </button>
      </div>
      <p class="text-muted">
        電腦需保持開機與 Nyxia 運行。不需要另外開啟 Chrome 控制頁。所有自動啟動選項預設關閉。
      </p>
      <p v-if="snapshot?.lastError" class="text-accent-danger">
        最近錯誤：{{ snapshot.lastError.message }} ·
        {{ new Date(snapshot.lastError.at).toLocaleString() }}
      </p>
    </template>

    <template v-if="tab === 'wizard'">
      <div class="remote-progress">
        <span>設定進度 {{ step + 1 }} / {{ remoteSteps.length }}</span
        ><progress
          :value="step + 1"
          :max="remoteSteps.length"
          aria-label="目前閱讀步驟，並非驗收進度"
        />
      </div>
      <div class="remote-wizard">
        <nav class="remote-steps" aria-label="設定精靈步驟">
          <button
            v-for="(item, index) in remoteSteps"
            :key="item.title"
            :aria-current="step === index ? 'step' : undefined"
            class="px-3 py-2 rounded-lg border border-white/10 transition-colors duration-200"
            :class="step === index ? 'text-accent-primary bg-secondary' : 'text-secondary'"
            @click="step = index"
          >
            {{ index + 1 }}. {{ item.title }}
          </button>
        </nav>
        <article class="bg-secondary rounded-lg p-4 space-y-4">
          <h3 class="text-lg font-semibold">步驟 {{ step + 1 }}：{{ guide.title }}</h3>
          <p>{{ guide.purpose }}</p>
          <RemoteGuideImage
            :step="step"
            :title="guide.title"
            :instruction="guide.instructions[0]"
          />
          <p class="text-secondary">{{ guide.why }}</p>
          <ol class="list-decimal pl-5 space-y-2">
            <li v-for="instruction in guide.instructions" :key="instruction">{{ instruction }}</li>
          </ol>
          <div class="flex flex-wrap gap-3">
            <a
              v-for="link in guide.links"
              :key="link.url"
              :href="link.url"
              target="_blank"
              rel="noopener noreferrer"
              class="text-accent-primary underline"
              >{{ link.label }}</a
            >
          </div>
          <details v-if="guide.commands.length" class="remote-manual">
            <summary>手動操作方式</summary>
            <div
              v-for="command in guide.commands"
              :key="command"
              class="bg-primary p-3 rounded-lg space-y-2"
            >
              <code class="block break-all text-sm">{{ command }}</code
              ><button class="text-accent-primary" @click="copy(command)">複製命令</button>
            </div>
          </details>
          <p class="text-secondary">驗證方式：{{ guide.verify }}</p>
          <p class="text-secondary">成功條件：{{ guide.success }}</p>
          <details>
            <summary>常見錯誤與排解</summary>
            <p class="text-muted">{{ guide.failure }}</p>
          </details>
          <label class="flex items-start gap-2 text-secondary"
            ><input
              v-model="attestations[step]"
              type="checkbox"
              class="mt-1 accent-accent-primary"
            />我已自行完成此步驟的確認（人工紀錄，本頁關閉後不保留，不代表自動驗收通過）</label
          >
        </article>
      </div>
      <div class="remote-wizard-footer flex flex-wrap gap-3">
        <button
          :disabled="step === 0"
          class="px-4 py-2 bg-secondary rounded-lg disabled:opacity-50"
          @click="step--"
        >
          上一步</button
        ><button
          :disabled="step === 7"
          class="px-4 py-2 bg-secondary rounded-lg disabled:opacity-50"
          @click="step++"
        >
          {{ step === 5 ? '略過 TURN，繼續' : '下一步' }}
        </button>
        <button class="text-accent-primary px-4 py-2 rounded-lg" @click="tab = 'settings'">
          填寫服務設定
        </button>
        <button
          :disabled="!available || busy"
          class="text-accent-primary px-4 py-2 rounded-lg disabled:opacity-50"
          @click="run('environment')"
        >
          檢查環境
        </button>
        <button
          :disabled="!available || busy"
          class="text-accent-primary px-4 py-2 rounded-lg disabled:opacity-50"
          @click="run('probe')"
        >
          驗證服務
        </button>
      </div>
      <ul class="space-y-2">
        <li
          v-for="item in [...checks, ...probes]"
          :key="item.id"
          class="bg-secondary p-3 rounded-lg"
        >
          {{
            item.ok === true
              ? '通過'
              : item.ok === false
                ? item.optional
                  ? '選用項目未安裝'
                  : '未通過'
                : '待驗證'
          }}
          · {{ item.message }}
        </li>
      </ul>
      <section class="bg-secondary p-4 rounded-lg space-y-3">
        <h3 class="font-semibold">發布預覽與操作</h3>
        <p class="text-secondary">
          每次修改設定後，先產生預覽。所有發布／授權操作都需確認；此頁不會自動部署。
        </p>
        <button
          :disabled="!available || busy"
          class="bg-accent-primary text-primary px-4 py-2 rounded-lg disabled:opacity-50"
          @click="run('preview')"
        >
          產生發布預覽
        </button>
        <div v-if="plan" class="text-secondary space-y-2">
          <p>Worker：{{ plan.worker }} · Pages：{{ plan.pages }}</p>
          <p>
            公開資源 {{ plan.files }} 個，共 {{ bytes(plan.bytes) }}，目的網站 {{ plan.origin }}
          </p>
          <p class="break-all">排除項目：{{ plan.excluded.join('、') || '無額外項目' }}</p>
        </div>
        <div class="flex flex-wrap gap-2">
          <button
            v-for="job in [
              { id: 'login', label: '登入 Cloudflare' },
              { id: 'account', label: '檢查 Cloudflare 帳號' },
              { id: 'worker', label: '發布信令服務' },
              { id: 'create-pages', label: '建立 Pages 專案' },
              { id: 'pages', label: '發布 PWA' },
              { id: 'admin-secret', label: '設定 Worker 管理金鑰' },
              { id: 'turn-id', label: '設定 TURN Key ID' },
              { id: 'turn-token', label: '設定 TURN Token' },
            ]"
            v-show="
              {
                login: 1,
                account: 1,
                worker: 2,
                'create-pages': 3,
                pages: 3,
                'admin-secret': 4,
                'turn-id': 5,
                'turn-token': 5,
              }[job.id] === step
            "
            :key="job.id"
            :disabled="
              !available ||
              busy ||
              (!plan && !['login', 'account'].includes(job.id)) ||
              (job.id.startsWith('turn-') && !configuration.turnEnabled)
            "
            class="bg-primary border border-white/10 px-3 py-2 rounded-lg transition-colors duration-200 hover:bg-opacity-80 disabled:opacity-50"
            @click="publish(job.id)"
          >
            {{ job.label }}
          </button>
          <button
            v-if="snapshot?.job"
            class="text-accent-danger px-3 py-2 rounded-lg"
            @click="cancelJob"
          >
            取消目前程序
          </button>
        </div>
        <p v-if="snapshot?.job" role="status">
          目前程序：{{ snapshot.job.action }}，等待實際結果；瀏覽器授權請自行完成。
        </p>
        <details
          v-for="item in snapshot?.history || []"
          :key="item.at"
          class="bg-primary p-3 rounded-lg"
        >
          <summary>
            {{ item.action }} · {{ item.success ? '程序完成' : '程序失敗' }} ·
            {{ new Date(item.at).toLocaleString() }}
          </summary>
          <pre class="mt-3 whitespace-pre-wrap break-all text-sm text-secondary">{{
            item.output
          }}</pre>
        </details>
      </section>
    </template>

    <p v-if="tab === 'settings' && !available" class="text-secondary">
      請在桌面版設定服務與密鑰；不要在手機或公開網頁輸入管理密鑰。
    </p>
    <form
      v-if="tab === 'settings' && available"
      class="space-y-4"
      @submit.prevent="run('save', { settings: configuration, secrets })"
    >
      <p class="text-secondary">
        修改服務設定前先停止遠端存取。密鑰欄留空會保留既有值，不會回傳或顯示已儲存的密鑰。
      </p>
      <div class="grid sm:grid-cols-2 gap-4">
        <h3 class="remote-form-heading">Cloudflare 服務</h3>
        <label class="space-y-2"
          >信令 HTTPS 網址<input
            v-model="configuration.signalingOrigin"
            type="url"
            placeholder="https://你的服務.workers.dev"
            class="block w-full bg-secondary rounded-lg p-3"
        /></label>
        <label class="space-y-2"
          >PWA HTTPS 網址<input
            v-model="configuration.appOrigin"
            type="url"
            placeholder="https://你的專案.pages.dev"
            class="block w-full bg-secondary rounded-lg p-3"
        /></label>
        <label class="space-y-2"
          >Worker 名稱<input
            v-model="configuration.workerName"
            class="block w-full bg-secondary rounded-lg p-3"
        /></label>
        <label class="space-y-2"
          >Pages 專案名稱<input
            v-model="configuration.pagesProject"
            class="block w-full bg-secondary rounded-lg p-3"
        /></label>
        <h3 class="remote-form-heading">安全金鑰與 Agent</h3>
        <label class="space-y-2"
          >管理金鑰（{{ snapshot?.settings.hasAdminToken ? '已安全儲存' : '尚未設定' }}）<input
            v-model="secrets.adminToken"
            type="password"
            autocomplete="new-password"
            class="block w-full bg-secondary rounded-lg p-3"
        /></label>
        <label class="space-y-2"
          >Agent 控制埠<input
            v-model.number="configuration.agentPort"
            type="number"
            min="1024"
            max="65535"
            class="block w-full bg-secondary rounded-lg p-3"
        /></label>
      </div>
      <button
        type="button"
        :disabled="!available || busy || online"
        class="text-accent-primary px-4 py-2 rounded-lg disabled:opacity-50"
        @click="run('generate-key')"
      >
        產生管理金鑰
      </button>
      <fieldset class="bg-secondary rounded-lg p-4 space-y-3">
        <legend class="font-semibold">啟動與背景行為</legend>
        <label class="flex items-center gap-2"
          ><input role="switch" v-model="configuration.autoStart" type="checkbox" />開啟 Nyxia
          時自動啟動遠端存取</label
        >
        <label class="flex items-center gap-2"
          ><input
            role="switch"
            v-model="configuration.keepInTray"
            type="checkbox"
          />隱藏至系統匣時保持遠端連線</label
        >
        <label class="flex items-center gap-2"
          ><input
            role="switch"
            v-model="configuration.restartOnFailure"
            type="checkbox"
          />主機異常或休眠恢復後重新啟動（最多三次）</label
        >
        <p class="text-muted">
          結束 Nyxia 一律停止遠端服務。上述選項預設關閉，儲存設定不會立即開放遠端存取。
        </p>
      </fieldset>
      <fieldset class="bg-secondary rounded-lg p-4 space-y-3">
        <legend class="font-semibold">TURN 備援</legend>
        <label class="flex items-center gap-2"
          ><input
            role="switch"
            v-model="configuration.turnEnabled"
            type="checkbox"
          />我了解中繼可能有費用，選擇啟用 TURN 備援</label
        >
        <label v-if="configuration.turnEnabled" class="block"
          >TURN Key ID<input
            v-model="secrets.turnKeyId"
            type="password"
            autocomplete="new-password"
            class="block w-full bg-primary rounded-lg p-3 mt-2"
        /></label>
        <label v-if="configuration.turnEnabled" class="block"
          >TURN API Token<input
            v-model="secrets.turnKeyToken"
            type="password"
            autocomplete="new-password"
            class="block w-full bg-primary rounded-lg p-3 mt-2"
        /></label>
        <p class="text-muted">
          需另外在精靈將兩個 Secret 設定至 Worker。取消選用後，桌面重新啟動的房間將停止核發
          TURN；先前核發的憑證仍可能在 TTL 內有效。
        </p>
      </fieldset>
      <p v-if="dirty" role="status" class="text-accent-primary">有尚未儲存的變更</p>
      <button type="button" :disabled="!snapshot || busy" @click="discardChanges">取消變更</button>
      <button
        type="submit"
        :disabled="!available || busy || online"
        class="bg-accent-primary text-primary px-4 py-2 rounded-lg transition-colors duration-200 hover:bg-opacity-80 disabled:opacity-50"
      >
        安全儲存設定
      </button>
    </form>

    <template v-if="tab === 'devices'">
      <button
        :disabled="!available || busy || !online"
        class="bg-accent-primary text-primary px-4 py-2 rounded-lg disabled:opacity-50"
        @click="run('invite')"
      >
        配對新裝置
      </button>
      <p v-if="invitationExpiry" class="text-muted">
        本次邀請到 {{ invitationExpiry }} 有效，僅供你自己的手機掃描。
      </p>
      <h3 class="font-semibold">待確認裝置</h3>
      <p v-if="!snapshot?.devices.pending.length" class="text-muted">目前沒有配對請求</p>
      <article
        v-for="item in snapshot?.devices.pending || []"
        :key="item.id"
        class="bg-secondary p-4 rounded-lg space-y-3"
      >
        <p class="break-all">裝置金鑰：{{ item.device }}</p>
        <p class="text-secondary">請先比對手機的完整金鑰，再確認。</p>
        <input
          v-model="deviceNames[item.id]"
          aria-label="裝置名稱"
          placeholder="例如我的 iPhone"
          class="bg-primary rounded-lg p-3 w-full"
        /><button
          :disabled="busy"
          class="text-accent-primary"
          @click="
            run('approve', {
              pending: item.id,
              device: item.device,
              name: deviceNames[item.id] || '已配對裝置',
            })
          "
        >
          確認配對
        </button>
      </article>
      <h3 class="font-semibold">已配對裝置</h3>
      <div v-if="!snapshot?.devices.devices.length" class="remote-empty">
        <h3>新增你的第一台裝置</h3>
        <p>服務啟動後，使用 QR Code 安全配對手機，再在電腦比對裝置金鑰。</p>
        <button @click="tab = configured ? 'overview' : 'wizard'">
          {{ configured ? '前往啟動服務' : '開始設定' }}
        </button>
      </div>
      <article
        v-for="item in snapshot?.devices.devices || []"
        :key="item.id"
        class="bg-secondary p-4 rounded-lg space-y-2"
      >
        <p>{{ item.name }}</p>
        <p class="break-all text-muted">{{ item.id }}</p>
        <button
          :disabled="busy || !online"
          class="text-accent-danger px-3 py-2 rounded-lg disabled:opacity-50"
          @click="run('revoke', { device: item.id })"
        >
          撤銷存取
        </button>
      </article>
    </template>

    <template v-if="tab === 'diagnostics'">
      <div class="remote-metrics">
        <article class="bg-secondary">
          <p>連線延遲</p>
          <strong>{{
            diagnostics?.peers[0]?.rttMs == null
              ? '—'
              : diagnostics.peers[0].rttMs.toFixed(1) + ' ms'
          }}</strong>
        </article>
        <article class="bg-secondary">
          <p>傳送速度</p>
          <strong>{{
            diagnostics?.peers[0]?.sendBytesPerSecond == null
              ? '—'
              : speed(diagnostics.peers[0].sendBytesPerSecond)
          }}</strong>
        </article>
        <article class="bg-secondary">
          <p>累計傳送</p>
          <strong>{{
            diagnostics?.peers[0]?.bytesSent == null ? '—' : bytes(diagnostics.peers[0].bytesSent)
          }}</strong>
        </article>
        <article class="bg-secondary">
          <p>主機自動恢復</p>
          <strong>{{ snapshot?.restarts ?? '—' }}</strong>
        </article>
      </div>
      <section class="remote-empty">
        <h3>即時傳輸速度</h3>
        <svg
          v-if="transferSamples.length > 1"
          class="w-full h-32 text-accent-primary"
          viewBox="0 0 600 120"
          role="img"
          aria-label="最近最多六十次實際取樣的收發總速度，相對峰值"
        >
          <polyline :points="transferPoints" fill="none" stroke="currentColor" stroke-width="2" />
        </svg>
        <p v-else>等待至少兩次有效取樣，不繪製模擬圖表。</p>
        <p class="text-muted">僅顯示本頁實際收發總速度取樣，最多六十筆；非歷史帳單。</p>
      </section>
      <section class="remote-health">
        <h3>服務健康檢查</h3>
        <button :disabled="!available || busy" @click="run('environment')">檢查本機環境</button
        ><button :disabled="!available || busy" @click="run('probe')">檢查雲端與 ICE</button>
        <p v-for="item in [...checks, ...probes]" :key="item.id">
          {{ item.ok === true ? '通過' : item.ok === false ? '未通過' : '未檢測' }} ·
          {{ item.message }}
        </p>
        <p v-if="!checks.length && !probes.length">尚未檢測，請執行檢查。</p>
      </section>
      <p v-if="snapshot?.lastError" role="alert">
        最近錯誤：{{ snapshot.lastError.message }} ·
        {{ new Date(snapshot.lastError.at).toLocaleString() }}
      </p>
      <button
        :disabled="!available || busy || !online"
        class="text-accent-primary px-4 py-2 rounded-lg disabled:opacity-50"
        @click="run('diagnostics')"
      >
        取得實際連線統計
      </button>
      <p class="text-secondary">{{ diagnostics?.natType || '尚未取得統計，不顯示模擬數據。' }}</p>
      <p class="text-muted">{{ diagnostics?.billing }}</p>
      <p v-if="diagnostics && !diagnostics.peers.length" class="text-muted">
        目前沒有已建立的裝置連線。
      </p>
      <article
        v-for="item in diagnostics?.peers || []"
        :key="item.peer"
        class="bg-secondary rounded-lg p-4 space-y-2"
      >
        <p class="break-all">{{ item.device || '驗證中裝置' }}</p>
        <p>
          路徑：{{
            item.route === 'turn' ? 'TURN 中繼' : item.route === 'p2p' ? 'P2P 直連' : '尚未取得'
          }}
        </p>
        <p>ICE：{{ item.iceState }} · DataChannel：{{ item.dataChannelState }}</p>
        <p>延遲：{{ item.rttMs == null ? '未取得' : `${item.rttMs.toFixed(1)} ms` }}</p>
        <p>
          傳送 {{ speed(item.sendBytesPerSecond) }} · 接收 {{ speed(item.receiveBytesPerSecond) }}
        </p>
        <p>此連線累計：傳送 {{ bytes(item.bytesSent) }} · 接收 {{ bytes(item.bytesReceived) }}</p>
        <p>此主機工作階段的裝置重連次數：{{ item.reconnects ?? '未取得' }}</p>
      </article>
      <p class="text-muted">
        主機自動重新啟動次數：{{
          snapshot?.restarts ?? '未取得'
        }}。計量含協定流量，不能當作正式帳單。
      </p>
    </template>

    <template v-if="tab === 'help'">
      <div class="remote-hero">
        <h3>隨時隨地使用 Nyxia</h3>
        <p>部署、配對、日常操作與安全管理</p>
        <button @click="tab = 'wizard'">開啟圖文設定指南</button>
      </div>
      <label
        >搜尋使用說明<input
          v-model="helpSearch"
          type="search"
          placeholder="搜尋手機、TURN、播放或安全問題"
      /></label>
      <p v-if="!helpItems.length" class="text-muted">沒有符合的說明，請換個關鍵字。</p>
      <details
        v-for="[question, answer] in helpItems"
        :key="question"
        class="bg-secondary rounded-lg p-4 space-y-2"
      >
        <summary class="font-semibold">{{ question }}</summary>
        <p class="text-secondary">{{ answer }}</p>
      </details></template
    >
    <QrCodeDialog
      v-model:show="qr"
      :url="invitation"
      network-hint="手機可使用 Wi-Fi 或行動網路，請在電腦確認相同裝置金鑰。"
    />
  </section>
</template>

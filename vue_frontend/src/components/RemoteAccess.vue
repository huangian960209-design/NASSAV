<script setup>
import { onBeforeUnmount, onMounted, ref } from 'vue'
import QrCodeDialog from './QrCodeDialog.vue'
import ConfirmDialog from './ConfirmDialog.vue'
import { localControl, startRemoteHost } from '../transport/remote-host.js'
import { connectRemote } from '../transport/remote-connection.js'
import {
  loadProfile,
  saveProfile,
  forgetProfile,
  validateProfile,
} from '../transport/remote-profile.js'
import { keyId } from '../../../remote-access/shared/identity.js'
import { deviceIdentity } from '../transport/remote-profile.js'

const host = ref(false)
const busy = ref(false)
const status = ref('尚未連線')
const error = ref('')
const config = ref(null)
const state = ref({ devices: [], pending: [] })
const invitation = ref('')
const expires = ref('')
const showQr = ref(false)
const confirmation = ref(null)
const profile = ref(null)
const fingerprint = ref('')
const statuses = {
  connecting: '正在建立連線',
  'awaiting-approval': '請在電腦確認此裝置',
  authenticating: '正在驗證裝置',
  connected: '已連線',
  disconnected: '已中斷連線',
}
let control
let server
let peer
let refreshTimer
let connectionController
let removeDesktopCommands
const desktopHost = window.nyxiaRemoteHost

async function run(action) {
  if (busy.value) return
  busy.value = true
  error.value = ''
  try {
    await action()
  } catch (reason) {
    desktopHost?.state('error')
    error.value = reason.message || '操作失敗'
    status.value = '未連線'
  } finally {
    busy.value = false
  }
}
async function refresh() {
  if (control) state.value = await control('state')
}
async function start() {
  await run(async () => {
    server?.stop()
    server = await startRemoteHost(control, {
      onState: (value) => {
        status.value = statuses[value] || value
        desktopHost?.state(value)
      },
    })
    await refresh()
  })
}
function stopHost() {
  server?.stop()
  server = null
}
async function invite() {
  await run(async () => {
    const result = await control('invite', {})
    invitation.value = result.link
    expires.value = new Date(result.expires).toLocaleTimeString()
    showQr.value = true
  })
}
async function connect() {
  await run(async () => {
    if (!profile.value) throw new Error('請先掃描電腦產生的配對連結')
    peer?.disconnect()
    connectionController?.abort()
    connectionController = new AbortController()
    peer = await connectRemote(profile.value, {
      signal: connectionController.signal,
      onState: (value) => {
        status.value = statuses[value] || value
      },
    })
    const checked = await peer.request({
      path: '/nassav/api/auth/session',
      method: 'GET',
      headers: {},
    })
    if (checked.status !== 200) throw new Error('已建立裝置連線，但影片庫後端尚未就緒')
    await saveProfile(peer.profile)
    if (!navigator.serviceWorker)
      throw new Error('此瀏覽器無法啟用遠端媒體傳輸，請使用 HTTPS 下的 Safari 或 Chrome')
    await navigator.serviceWorker.register('/sw.js')
    await navigator.serviceWorker.ready
    profile.value = peer.profile
  })
}
async function confirm() {
  const action = confirmation.value
  confirmation.value = null
  await run(async () => {
    if (action.type === 'approve') await server.approve(action.id, '已配對裝置')
    else if (action.type === 'revoke') await server.revoke(action.id)
    else {
      peer?.disconnect()
      await forgetProfile()
      profile.value = null
      status.value = '已移除此電腦'
    }
    await refresh()
  })
}
onMounted(() => {
  void run(async () => {
    const params = new URLSearchParams(location.hash.slice(1))
    const token = params.get('host') || sessionStorage.getItem('nassav-agent-token')
    if (params.has('host') || params.has('pair')) history.replaceState(null, '', location.pathname)
    if (token && location.hostname === '127.0.0.1') {
      host.value = true
      sessionStorage.setItem('nassav-agent-token', token)
      control = localControl(token)
      config.value = await control('config')
      await refresh()
      refreshTimer = setInterval(() => {
        void refresh().catch(() => {
          status.value = '本機 Agent 已停止'
        })
      }, 2000)
    } else {
      profile.value = params.has('pair')
        ? validateProfile(JSON.parse(params.get('pair')))
        : await loadProfile()
      fingerprint.value = await keyId((await deviceIdentity()).publicKey)
    }
  }).then(async () => {
    if (!desktopHost || !host.value || !control) return
    removeDesktopCommands = desktopHost.onCommand(async (command) => {
      try {
        if (!server) throw new Error('主機尚未連線')
        let value
        if (command.action === 'approve')
          value = await server.approve(
            command.payload.pending,
            command.payload.name || '已配對裝置'
          )
        else if (command.action === 'revoke') value = await server.revoke(command.payload.device)
        else if (command.action === 'diagnostics') value = await server.diagnostics()
        else throw new Error('Unsupported host command')
        desktopHost.result(command.id, { value: value ?? { ok: true } })
      } catch {
        desktopHost.result(command.id, { error: true })
      }
    })
    await start()
  })
})
onBeforeUnmount(() => {
  clearInterval(refreshTimer)
  removeDesktopCommands?.()
  connectionController?.abort()
  peer?.disconnect()
  server?.stop()
})
</script>

<template>
  <main class="min-h-screen bg-primary text-primary p-4 sm:p-8">
    <div class="max-w-2xl mx-auto space-y-6">
      <header class="space-y-2">
        <h1 class="text-2xl font-semibold">NASSAV 遠端存取</h1>
        <p class="text-secondary">{{ host ? '電腦端連線管理' : '連接你的私人影片庫' }}</p>
      </header>
      <p role="status" class="bg-secondary rounded-lg p-4">{{ status }}</p>
      <p v-if="error" role="alert" class="text-accent-danger">{{ error }}</p>
      <template v-if="host">
        <section class="bg-secondary rounded-lg p-4 space-y-4">
          <p class="text-secondary">
            啟用後請保持此頁開啟。新裝置須在這台電腦確認，並另行登入影片庫。
          </p>
          <p v-if="config && !config.configured" class="text-secondary">
            請先設定信令服務、PWA 網址與服務端密鑰，再重新啟動 Agent。設定方式見遠端存取部署文件。
          </p>
          <div class="flex flex-wrap gap-3">
            <button
              :disabled="busy || !config?.configured"
              class="bg-accent-primary text-primary px-4 py-2 rounded-lg transition-colors duration-200 hover:bg-opacity-80 disabled:opacity-50"
              @click="start"
            >
              啟用連線
            </button>
            <button
              :disabled="busy || !server"
              class="bg-accent-primary text-primary px-4 py-2 rounded-lg transition-colors duration-200 hover:bg-opacity-80 disabled:opacity-50"
              @click="invite"
            >
              配對新裝置
            </button>
            <button
              :disabled="busy || !server"
              class="bg-secondary border border-white/10 px-4 py-2 rounded-lg transition-colors duration-200 hover:bg-opacity-80 disabled:opacity-50"
              @click="stopHost"
            >
              停止遠端連線
            </button>
          </div>
          <div v-if="invitation" class="space-y-2">
            <p class="text-muted">配對連結到 {{ expires }} 到期，僅限一次使用。</p>
            <textarea
              :value="invitation"
              readonly
              aria-label="配對連結"
              class="w-full bg-primary text-primary rounded-lg p-3"
              rows="3"
            ></textarea>
            <button class="text-accent-primary px-4 py-2 rounded-lg" @click="showQr = true">
              顯示 QR Code
            </button>
          </div>
        </section>
        <section class="space-y-3">
          <h2 class="text-lg font-semibold">待確認裝置</h2>
          <p v-if="!state.pending.length" class="text-muted">目前沒有配對請求</p>
          <article
            v-for="item in state.pending"
            :key="item.id"
            class="bg-secondary rounded-lg p-4 space-y-3"
          >
            <p class="text-secondary">請比對手機上顯示的裝置金鑰，確認完全相同後再允許存取。</p>
            <p class="break-all text-muted text-sm">裝置金鑰：{{ item.device }}</p>
            <button
              :disabled="busy || !server"
              class="bg-accent-primary text-primary px-4 py-2 rounded-lg transition-colors duration-200 hover:bg-opacity-80"
              @click="confirmation = { type: 'approve', id: item.id }"
            >
              確認配對
            </button>
          </article>
        </section>
        <section class="space-y-3">
          <h2 class="text-lg font-semibold">已配對裝置</h2>
          <p v-if="!state.devices.length" class="text-muted">尚未配對裝置</p>
          <article
            v-for="item in state.devices"
            :key="item.id"
            class="bg-secondary rounded-lg p-4 space-y-3"
          >
            <p>{{ item.name }}</p>
            <p class="break-all text-muted text-sm">{{ item.id }}</p>
            <button
              :disabled="busy || !server"
              class="text-accent-danger px-4 py-2 rounded-lg transition-colors duration-200 hover:bg-opacity-80"
              @click="confirmation = { type: 'revoke', id: item.id }"
            >
              撤銷存取
            </button>
          </article>
        </section>
      </template>
      <section v-else class="bg-secondary rounded-lg p-4 space-y-4">
        <p v-if="fingerprint" class="break-all text-muted text-sm">此裝置金鑰：{{ fingerprint }}</p>
        <p class="text-secondary">
          {{
            profile
              ? '配對時請保持此頁開啟，並在電腦端確認裝置。連線後開啟影片庫並登入。'
              : '請在電腦端啟用遠端連線，再掃描配對 QR Code。'
          }}
        </p>
        <div class="flex flex-wrap gap-3">
          <button
            :disabled="busy || !profile"
            class="bg-accent-primary text-primary px-4 py-2 rounded-lg transition-colors duration-200 hover:bg-opacity-80 disabled:opacity-50"
            @click="connect"
          >
            連線並驗證裝置
          </button>
          <a
            v-if="peer && !peer.closed"
            href="/"
            class="bg-accent-primary text-primary px-4 py-2 rounded-lg transition-colors duration-200 hover:bg-opacity-80"
            >開啟影片庫</a
          >
          <button
            v-if="profile"
            :disabled="busy"
            class="text-accent-danger px-4 py-2 rounded-lg"
            @click="confirmation = { type: 'forget' }"
          >
            移除此電腦
          </button>
        </div>
      </section>
      <QrCodeDialog
        v-model:show="showQr"
        :url="invitation"
        network-hint="手機可使用行動網路或 Wi-Fi；請在電腦端確認配對。"
      />
      <ConfirmDialog
        :show="!!confirmation"
        title="確認遠端存取變更"
        :message="
          confirmation?.type === 'approve'
            ? '允許這台裝置連線？它仍須登入影片庫才能存取內容。'
            : '移除後，這台裝置需要重新配對才能連線。'
        "
        @confirm="confirm"
        @cancel="confirmation = null"
      />
    </div>
  </main>
</template>

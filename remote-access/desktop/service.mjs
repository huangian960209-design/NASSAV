import { access, mkdir } from 'node:fs/promises'
import path from 'node:path'
import net from 'node:net'
import { spawnSync } from 'node:child_process'
import { RemoteSettings } from './settings.mjs'
import { createAgent } from '../agent/server.mjs'
import { syncRemoteFrontend } from './frontend-sync.mjs'
import {
  deploymentArguments,
  preparePublicBundle,
  prepareWorker,
  verifyPublicBundle,
  redactOutput,
  runWrangler,
} from './publish.mjs'

export function findDeploymentTools() {
  const locate = (name) => {
    const result = spawnSync(process.platform === 'win32' ? 'where.exe' : 'which', [name], {
      encoding: 'utf8',
      windowsHide: true,
    })
    return result.status === 0 ? result.stdout.trim().split(/\r?\n/)[0] : null
  }
  const node = locate('node')
  return {
    node,
    npmCli: node ? path.join(path.dirname(node), 'node_modules/npm/bin/npm-cli.js') : null,
    pnpm: Boolean(locate('pnpm')),
  }
}

async function exists(filename) {
  try {
    await access(filename)
    return true
  } catch {
    return false
  }
}
async function portAvailable(port) {
  return new Promise((resolve) => {
    const server = net.createServer()
    server.once('error', () => resolve(false))
    server.listen(port, '127.0.0.1', () => server.close(() => resolve(true)))
  })
}

export class DesktopRemoteService {
  constructor({
    directory,
    frontend,
    frontendSource,
    moduleRoot,
    cipher,
    createHost,
    env,
    agentFactory = createAgent,
    tools = findDeploymentTools,
    runner = runWrangler,
    backend = 'http://127.0.0.1:9790',
    schedule = setTimeout,
    cancel = clearTimeout,
  }) {
    this.directory = directory
    this.frontend = frontend
    this.moduleRoot = moduleRoot
    this.settings = new RemoteSettings(directory, cipher, env)
    this.frontendSource = frontendSource
    this.createHost = createHost
    this.agentFactory = agentFactory
    this.findTools = tools
    this.runner = runner
    this.backend = backend
    this.phase = 'stopped'
    this.lastError = null
    this.restarts = 0
    this.lastDiagnostics = null
    this.agent = null
    this.host = null
    this.busy = false
    this.generation = 0
    this.recovery = null
    this.plan = null
    this.job = null
    this.history = []
    this.desired = false
    this.schedule = schedule
    this.cancel = cancel
  }

  async initialize() {
    try {
      await this.settings.load()
    } catch {
      this.initializationError = '無法解密或讀取遠端設定，請使用原 Windows 帳號並檢查設定檔權限'
      this.error(this.initializationError)
    }
    return this.status()
  }
  async prepareFrontend() {
    if (this.frontendSource)
      await syncRemoteFrontend(
        this.frontendSource,
        this.frontend,
        path.join(this.directory, 'frontend-staging')
      )
  }
  status() {
    return {
      phase: this.phase,
      settings: this.settings.read(),
      devices: this.agent?.authority.state() || { devices: [], pending: [] },
      diagnostics: this.lastDiagnostics,
      restarts: this.restarts,
      lastError: this.lastError,
      busy: this.busy,
      job: this.job ? { action: this.job.action, startedAt: this.job.startedAt } : null,
      history: this.history.slice(-6),
      planId: this.plan?.id || null,
    }
  }
  error(message) {
    this.lastError = { message, at: Date.now() }
    this.phase = 'error'
  }

  async control(route, body) {
    if (!this.agentUrl) throw new Error('請先啟動遠端存取')
    const url = new URL(this.agentUrl)
    const token = new URLSearchParams(url.hash.slice(1)).get('host')
    const response = await fetch(url.origin + '/control/' + route, {
      method: body === undefined ? 'GET' : 'POST',
      headers: {
        Authorization: 'Bearer ' + token,
        Origin: url.origin,
        'Content-Type': 'application/json',
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(20000),
      redirect: 'error',
    })
    if (!response.ok) throw new Error('本機服務拒絕操作，請檢查連線或配對狀態')
    return response.json()
  }

  async start() {
    if (this.initializationError) throw new Error(this.initializationError)
    if (['starting', 'online'].includes(this.phase)) return this.status()
    const configuration = this.settings.public
    if (
      !configuration.signalingOrigin ||
      !configuration.appOrigin ||
      !this.settings.secrets.adminToken
    )
      throw new Error('請先完成網址與安全金鑰設定')
    if (!this.settings.cipher.available()) throw new Error('作業系統安全儲存不可用，遠端服務未啟動')
    this.desired = true
    const generation = ++this.generation
    this.phase = 'starting'
    try {
      const agent = await this.agentFactory({
        stateFile: path.join(this.directory, 'agent-state.bin'),
        staticRoot: path.join(this.frontend, 'insights-addon'),
        backend: this.backend,
        signaling: configuration.signalingOrigin,
        publicOrigin: configuration.appOrigin,
        cloudAdminToken: this.settings.secrets.adminToken,
        allowTurn: configuration.turnEnabled,
        stateCodec: {
          encode: (text) => this.settings.cipher.encrypt(text),
          decode: (data) => this.settings.cipher.decrypt(data),
        },
      })
      if (generation !== this.generation) {
        await agent.stop()
        return this.status()
      }
      this.agent = agent
      const url = await agent.start(configuration.agentPort)
      if (generation !== this.generation) {
        await agent.stop()
        return this.status()
      }
      this.agentUrl = url
      const host = await this.createHost(url, (state) => {
        if (generation !== this.generation || !this.desired) return
        if (state === 'connected') this.phase = 'online'
        else void this.failed(generation)
      })
      if (generation !== this.generation || !this.desired) {
        host.destroy()
        await agent.stop()
        return this.status()
      }
      this.host = host
      this.phase = 'online'
      return this.status()
    } catch {
      if (generation === this.generation) await this.dispose()
      if (generation === this.generation)
        this.error('遠端服務啟動失敗：請檢查連接埠、金鑰、信令網址與允許的 Origin')
      throw new Error(this.lastError?.message || '啟動已取消')
    }
  }

  async dispose() {
    const host = this.host,
      agent = this.agent
    this.host = null
    this.agent = null
    this.agentUrl = null
    host?.destroy()
    if (agent) await agent.stop()
    this.lastDiagnostics = null
  }
  async stop() {
    this.desired = false
    ++this.generation
    this.cancel(this.recovery)
    this.recovery = null
    this.job?.controller.abort()
    await this.dispose()
    this.phase = 'stopped'
    return this.status()
  }
  async failed(generation) {
    if (generation !== this.generation || !this.desired) return
    await this.dispose()
    this.error('主機 Renderer 或信令連線已中斷')
    if (this.settings.public.restartOnFailure && this.restarts < 3 && this.desired) {
      this.restarts++
      this.recovery = this.schedule(
        () => {
          if (this.desired) void this.start().catch(() => this.failed(this.generation))
        },
        Math.min(30000, this.restarts * 3000)
      )
    }
  }
  async autoStart() {
    if (this.settings.public.autoStart) await this.start()
  }
  async hidden() {
    if (!this.settings.public.keepInTray) await this.stop()
  }
  async suspend() {
    this.resumeWanted = this.desired && this.settings.public.restartOnFailure
    await this.stop()
    this.phase = 'suspended'
  }
  async resume() {
    if (this.resumeWanted) {
      this.resumeWanted = false
      await this.start()
    }
  }

  async environment() {
    const tools = this.findTools()
    const nodeVersion = tools.node
      ? spawnSync(tools.node, ['--version'], { encoding: 'utf8', windowsHide: true }).stdout?.trim()
      : null
    let backendReady = false
    try {
      const response = await fetch(this.backend + '/nassav/api/auth/session', {
        signal: AbortSignal.timeout(5000),
        redirect: 'error',
      })
      backendReady = response.ok && typeof (await response.json()).data?.authenticated === 'boolean'
    } catch {
      /* report actual failure */
    }
    return [
      {
        id: 'runtime',
        ok: Number(process.versions.node.split('.')[0]) >= 22,
        message: `桌面內建 Node ${process.versions.node}`,
      },
      {
        id: 'node',
        ok: Boolean(nodeVersion && Number(nodeVersion.slice(1).split('.')[0]) >= 22),
        message: nodeVersion
          ? `系統 Node ${nodeVersion}（用於部署）`
          : '未找到系統 Node：請安裝 Node.js 22 LTS 後重新啟動應用',
      },
      {
        id: 'npm',
        ok: Boolean(tools.npmCli && (await exists(tools.npmCli))),
        message: 'npm 部署工具；缺少時重新安裝 Node.js',
      },
      {
        id: 'pnpm',
        ok: tools.pnpm,
        optional: true,
        message: 'pnpm 用於原始碼構建，已打包版本不需要它來啟動 Agent',
      },
      {
        id: 'backend',
        ok: backendReady,
        message: backendReady
          ? '本機 Django 可連線，尚未檢查帳號登入'
          : '本機 Django 尚未就緒，請先啟動影片庫',
      },
      {
        id: 'frontend',
        ok: await exists(path.join(this.frontend, 'insights-addon/remote.html')),
        message: '已構建的新版前端與遠端頁面',
      },
      {
        id: 'agent',
        ok: await exists(path.join(this.moduleRoot, 'agent/server.mjs')),
        message: 'Agent 程式資源',
      },
      {
        id: 'port',
        ok: Boolean(this.agent || (await portAvailable(this.settings.public.agentPort))),
        message: `本機控制埠 ${this.settings.public.agentPort}`,
      },
      {
        id: 'vault',
        ok: this.settings.cipher.available(),
        message: '作業系統安全儲存，無法使用時不儲存管理密鑰',
      },
    ]
  }

  async probe() {
    const settings = this.settings.public
    const result = []
    for (const [id, url] of [
      ['signal', settings.signalingOrigin && settings.signalingOrigin + '/health'],
      ['pwa', settings.appOrigin && settings.appOrigin + '/insights-addon/remote.html'],
    ]) {
      if (!url) {
        result.push({ id, ok: false, message: '尚未設定網址' })
        continue
      }
      try {
        const response = await fetch(url, {
          signal: AbortSignal.timeout(8000),
          redirect: 'error',
          cache: 'no-store',
        })
        const ok =
          response.ok &&
          (id === 'signal'
            ? (await response.json()).service === 'nyxia-remote-signal'
            : /遠端存取/.test(await response.text()))
        result.push({ id, ok, message: ok ? '服務已回應且格式正確' : '服務未就緒或回應格式不符' })
      } catch {
        result.push({ id, ok: false, message: '無法連線：請檢查網址、DNS 與部署結果' })
      }
    }
    if (this.agent) {
      try {
        const configuration = await this.control('config')
        if (!configuration.room) throw new Error('No room')
        const response = await fetch(settings.signalingOrigin + '/ice/' + configuration.room.room, {
          headers: { Authorization: 'Bearer ' + configuration.room.hostToken },
          signal: AbortSignal.timeout(10000),
          redirect: 'error',
        })
        const data = await response.json()
        result.push({
          id: 'ice',
          ok: response.ok && Array.isArray(data.iceServers),
          message: '僅確認 ICE 設定可取得，尚未驗證跨網路或 TURN 中繼成功',
        })
      } catch {
        result.push({ id: 'ice', ok: false, message: '無法取得 ICE 設定，請檢查房間及 TURN 憑證' })
      }
    } else result.push({ id: 'ice', ok: null, message: '啟動遠端存取後才能測試 ICE' })
    return result
  }

  async preview() {
    const settings = this.settings.public
    if (!settings.appOrigin) throw new Error('請先填入預定的 HTTPS PWA 網址')
    const tools = this.findTools()
    if (!tools.node || !tools.npmCli || !(await exists(tools.npmCli)))
      throw new Error('部署需要系統 Node.js 與 npm，請先完成環境檢查')
    const directory = path.join(this.directory, 'deploy')
    await mkdir(directory, { recursive: true })
    const bundle = await preparePublicBundle(
      this.frontend,
      path.join(directory, 'public'),
      this.settings.secrets
    )
    const configuration = await prepareWorker(this.moduleRoot, directory, settings)
    this.plan = {
      id: crypto.randomUUID(),
      bundle,
      configuration,
      tools,
      settings: JSON.stringify(settings),
    }
    return {
      id: this.plan.id,
      files: bundle.files,
      bytes: bundle.bytes,
      excluded: bundle.excluded,
      worker: settings.workerName,
      pages: settings.pagesProject,
      origin: settings.appOrigin,
    }
  }

  async deploy(action, planId) {
    const accountAction = ['login', 'account'].includes(action)
    if (
      !accountAction &&
      (!this.plan ||
        this.plan.id !== planId ||
        this.plan.settings !== JSON.stringify(this.settings.public))
    )
      throw new Error('設定已變更，請重新產生並確認發布預覽')
    if (this.job) throw new Error('另一個部署程序仍在執行')
    const plan = accountAction
      ? { tools: this.findTools(), configuration: '', bundle: { directory: '' } }
      : this.plan
    if (!plan.tools.node || !plan.tools.npmCli || !(await exists(plan.tools.npmCli)))
      throw new Error('需要系統 Node.js 與 npm 才能執行雲端操作')
    if (action === 'pages') await verifyPublicBundle(plan.bundle)
    const settings = this.settings.public,
      secrets = this.settings.secrets
    const secret = {
      'admin-secret': secrets.adminToken,
      'turn-id': secrets.turnKeyId,
      'turn-token': secrets.turnKeyToken,
    }[action]
    if (['admin-secret', 'turn-id', 'turn-token'].includes(action) && !secret)
      throw new Error('請先產生或填入必要密鑰')
    if (['turn-id', 'turn-token'].includes(action) && !settings.turnEnabled)
      throw new Error('請先確認費用說明並明確啟用 TURN')
    const args = deploymentArguments(action, settings, plan.configuration, plan.bundle.directory)
    const job = (this.job = { action, startedAt: Date.now(), controller: new AbortController() })
    try {
      const result = await this.runner(plan.tools.node, plan.tools.npmCli, args, {
        cwd: this.directory,
        input: secret,
        secrets,
        signal: job.controller.signal,
        timeout: action === 'login' ? 300000 : 180000,
      })
      this.history.push({ action, at: Date.now(), ...result })
      if (result.success && action === 'worker') {
        const found = result.output
          .match(/https:\/\/[a-z0-9-]+\.[a-z0-9-]+\.workers\.dev/g)
          ?.find((value) => new URL(value).hostname.startsWith(settings.workerName + '.'))
        if (found) {
          await this.settings.save({ ...settings, signalingOrigin: found })
          this.plan = null
        }
      }
      return result
    } catch (error) {
      const message = redactOutput(error.message || '程序未完成', secrets)
      this.history.push({
        action,
        at: Date.now(),
        success: false,
        output: message,
      })
      throw new Error(message)
    } finally {
      if (this.job === job) this.job = null
    }
  }

  async request(action, payload = {}) {
    if (action === 'status') return this.status()
    if (action === 'stop') return this.stop()
    if (this.initializationError && action !== 'environment')
      throw new Error(this.initializationError)
    if (action === 'cancel-job') {
      this.job?.controller.abort()
      return this.status()
    }
    if (this.busy) throw new Error('請等待目前的操作完成')
    this.busy = true
    try {
      switch (action) {
        case 'save':
          if (this.agent) throw new Error('請先停止遠端存取再修改設定')
          return await this.settings.save(payload.settings, payload.secrets)
        case 'generate-key':
          if (this.agent) throw new Error('請先停止服務再更換管理金鑰')
          return await this.settings.generate()
        case 'start':
          return await this.start()
        case 'restart':
          await this.stop()
          return await this.start()
        case 'environment':
          return await this.environment()
        case 'probe':
          return await this.probe()
        case 'preview':
          return await this.preview()
        case 'deploy':
          return await this.deploy(payload.action, payload.planId)
        case 'invite':
          return await this.control('invite', {})
        case 'approve':
          if (!this.host) throw new Error('主機未連線')
          return await this.host.call('approve', payload)
        case 'revoke':
          if (!this.host) throw new Error('主機未連線')
          return await this.host.call('revoke', payload)
        case 'diagnostics':
          if (!this.host) throw new Error('主機未連線')
          this.lastDiagnostics = await this.host.call('diagnostics', {})
          return this.lastDiagnostics
        default:
          throw new Error('不支援此遠端操作')
      }
    } finally {
      this.busy = false
    }
  }
}

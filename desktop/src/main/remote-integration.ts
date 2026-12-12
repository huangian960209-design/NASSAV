import { BrowserWindow, dialog, ipcMain, safeStorage } from 'electron'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { randomUUID } from 'node:crypto'

export interface RemoteManager {
  initialize(): Promise<unknown>
  prepareFrontend(): Promise<void>
  request(action: string, payload?: Record<string, unknown>): Promise<unknown>
  autoStart(): Promise<void>
  stop(): Promise<unknown>
  hidden(): Promise<void>
  suspend(): Promise<void>
  resume(): Promise<void>
}

interface HostHandle {
  destroy(): void
  call(action: string, payload: unknown): Promise<unknown>
}

export function trustedRemoteSender(
  event: Electron.IpcMainInvokeEvent,
  window: BrowserWindow | null
): boolean {
  return Boolean(
    window &&
    !window.isDestroyed() &&
    event.sender === window.webContents &&
    event.senderFrame === window.webContents.mainFrame
  )
}

export async function createRemoteHost(
  url: string,
  changed: (state: string) => void
): Promise<HostHandle> {
  const origin = new URL(url).origin
  const window = new BrowserWindow({
    show: false,
    width: 640,
    height: 600,
    webPreferences: {
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      backgroundThrottling: false,
      partition: 'nyxia-remote-host',
      preload: path.join(__dirname, 'remote-host-preload.js'),
    },
  })
  const pending = new Map<
    string,
    {
      resolve(value: unknown): void
      reject(error: Error): void
      timer: ReturnType<typeof setTimeout>
    }
  >()
  let closed = false
  let readyResolve: (() => void) | null = null
  let readyReject: ((error: Error) => void) | null = null
  const ready = new Promise<void>((resolve, reject) => {
    readyResolve = resolve
    readyReject = reject
  })
  const valid = (event: Electron.IpcMainEvent): boolean =>
    !window.isDestroyed() &&
    event.sender === window.webContents &&
    event.senderFrame === window.webContents.mainFrame
  const stateListener = (event: Electron.IpcMainEvent, state: unknown): void => {
    if (!valid(event) || !['connected', 'disconnected', 'error'].includes(String(state))) return
    if (state === 'connected') readyResolve?.()
    else readyReject?.(new Error('遠端主機連線未就緒'))
    changed(String(state))
  }
  const resultListener = (event: Electron.IpcMainEvent, id: unknown, result: unknown): void => {
    if (!valid(event) || typeof id !== 'string') return
    const request = pending.get(id)
    if (!request) return
    pending.delete(id)
    clearTimeout(request.timer)
    const response = result as { error?: boolean; value?: unknown }
    if (response?.error) request.reject(new Error('主機操作失敗，請重試或查看連線狀態'))
    else request.resolve(response?.value)
  }
  ipcMain.on('desktop:remote-host-state', stateListener)
  ipcMain.on('desktop:remote-host-result', resultListener)
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  window.webContents.session.setPermissionRequestHandler((_contents, _permission, callback) =>
    callback(false)
  )
  window.webContents.on('will-navigate', (event, target) => {
    try {
      if (new URL(target).origin !== origin) event.preventDefault()
    } catch {
      event.preventDefault()
    }
  })
  const handle: HostHandle = {
    destroy() {
      if (closed) return
      closed = true
      ipcMain.removeListener('desktop:remote-host-state', stateListener)
      ipcMain.removeListener('desktop:remote-host-result', resultListener)
      for (const request of pending.values()) {
        clearTimeout(request.timer)
        request.reject(new Error('主機已停止'))
      }
      pending.clear()
      readyReject?.(new Error('主機已停止'))
      if (!window.isDestroyed()) window.destroy()
    },
    call(action, payload) {
      if (closed) return Promise.reject(new Error('主機已停止'))
      return new Promise((resolve, reject) => {
        const id = randomUUID()
        const timer = setTimeout(() => {
          pending.delete(id)
          reject(new Error('主機操作逾時'))
        }, 30000)
        pending.set(id, { resolve, reject, timer })
        window.webContents.send('desktop:remote-host-command', { id, action, payload })
      })
    },
  }
  window.webContents.on('render-process-gone', () => {
    if (!closed) {
      readyReject?.(new Error('主機 Renderer 已結束'))
      changed('error')
    }
  })
  window.on('closed', () => {
    if (!closed) {
      handle.destroy()
      changed('error')
    }
  })
  const timeout = setTimeout(() => readyReject?.(new Error('主機啟動逾時')), 45000)
  try {
    await window.loadURL(url)
    await ready
    return handle
  } catch (error) {
    handle.destroy()
    throw error
  } finally {
    clearTimeout(timeout)
    readyResolve = null
    readyReject = null
  }
}

export async function createDesktopRemote(
  directory: string,
  frontend: string,
  frontendSource: string
): Promise<RemoteManager> {
  const moduleRoot = path.resolve(__dirname, '..', 'remote-access')
  const module = (await import(
    pathToFileURL(path.join(moduleRoot, 'desktop/service.mjs')).href
  )) as {
    DesktopRemoteService: new (options: Record<string, unknown>) => RemoteManager
  }
  const service = new module.DesktopRemoteService({
    directory,
    frontend,
    frontendSource,
    moduleRoot,
    createHost: createRemoteHost,
    cipher: {
      available: () =>
        safeStorage.isEncryptionAvailable() &&
        (process.platform !== 'linux' || safeStorage.getSelectedStorageBackend() !== 'basic_text'),
      encrypt: (value: string) => safeStorage.encryptString(value),
      decrypt: (value: Buffer) => safeStorage.decryptString(value),
    },
  })
  await service.initialize()
  return service
}

export async function confirmRemoteAction(
  window: BrowserWindow,
  action: string,
  payload: Record<string, unknown>,
  previous: Record<string, unknown> = {}
): Promise<boolean> {
  const settings = payload.settings as Record<string, unknown> | undefined
  const consequential =
    ['start', 'restart', 'approve', 'revoke'].includes(action) ||
    (action === 'deploy' && payload.action !== 'account') ||
    (action === 'save' &&
      Boolean(
        (settings?.autoStart && !previous.autoStart) ||
        (settings?.turnEnabled && !previous.turnEnabled)
      ))
  if (!consequential) return true
  const message =
    action === 'deploy'
      ? '允許執行這個 Cloudflare 操作？'
      : action === 'save'
        ? '儲存並啟用你選擇的自動啟動／TURN 設定？'
        : '確認變更遠端存取狀態？'
  const result = await dialog.showMessageBox(window, {
    type: 'question',
    title: 'Nyxia 遠端存取',
    message,
    detail:
      action === 'deploy'
        ? `操作：${String(payload.action || '')}。登入授權需在瀏覽器自行完成；發布會更新你的 Cloudflare 專案。TURN 中繼可能產生流量費用。`
        : action === 'approve'
          ? `請先比對手機的裝置金鑰：${String(payload.device || '')}。配對後仍需登入影片庫。`
          : '遠端裝置仍須配對與帳號登入。開啟自動啟動後，未來啟動 Nyxia 會依設定開啟遠端服務。',
    buttons: ['取消', '確認'],
    defaultId: 0,
    cancelId: 0,
  })
  return result.response === 1
}

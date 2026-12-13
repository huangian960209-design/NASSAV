import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { app, BrowserWindow, dialog, ipcMain, Menu, shell, Tray, powerMonitor } from 'electron'
import {
  createDesktopRemote,
  confirmRemoteAction,
  trustedRemoteSender,
} from './remote-integration.js'
import type { RemoteManager } from './remote-integration.js'
import { BRAND, LEGACY_USER_DATA_DIR_NAME } from './brand.js'
import { createShutdownController } from './application-restart.js'
import { SpawnCommandRunner, FileLogger } from './command-runner.js'
import { NativeStackManager, readLanAccessState } from './native-stack-manager.js'
import { ProcessSupervisor } from './process-supervisor.js'
import {
  createRuntimePaths,
  loadDesktopConfig,
  makeDesktopConfig,
  saveDesktopConfig,
} from './runtime-config.js'
import { ServiceManager } from './service-manager.js'
import type {
  DesktopConfig,
  LanAccessState,
  SetupInput,
  StartupProgress,
  WindowChromeState,
  WindowTitleBarTheme,
} from './types.js'
import {
  applyWindowBorderless,
  applyWindowFullscreen,
  applyWindowTitleBarTheme,
  buildMainWindowOptions,
  readWindowChromeState,
} from './window-chrome.js'

let splashWindow: BrowserWindow | null = null
let mainWindow: BrowserWindow | null = null
let tray: Tray | null = null
let mainWindowBorderless = false
let mainWindowTitleBarTheme: WindowTitleBarTheme = 'dark'
let serviceManager: ServiceManager | null = null
let activeConfig: DesktopConfig | null = null
let settingsFile = ''
let logDirectory = ''
let pendingPassword: string | undefined
let persistConfigAfterStart = false
let starting = false
let creatingMainWindow = false
let allowQuit = false
let remoteManager: RemoteManager | null = null
let remoteInitializationError: string | null = null
const shutdown = createShutdownController({
  relaunch: () => app.relaunch(),
  releaseSingleInstanceLock: () => {
    app.releaseSingleInstanceLock()
  },
  exit: (code) => {
    allowQuit = true
    app.exit(code)
  },
})

// Preserve Chromium userData (%APPDATA%\NASSAV) across productName rebranding.
app.setPath('userData', path.join(app.getPath('appData'), LEGACY_USER_DATA_DIR_NAME))

const hasSingleInstanceLock = app.requestSingleInstanceLock()
if (!hasSingleInstanceLock) {
  app.quit()
}

app.on('second-instance', () => {
  revealMainWindow()
})

app.on('activate', () => {
  revealMainWindow()
})

app.whenReady().then(async () => {
  const localAppData = process.env.LOCALAPPDATA ?? app.getPath('userData')
  const paths = createRuntimePaths(
    localAppData,
    process.resourcesPath,
    app.getVersion(),
    app.isPackaged
  )
  const logger = new FileLogger(paths.logDir)
  logDirectory = paths.logDir
  const runner = new SpawnCommandRunner(logger)
  const supervisor = new ProcessSupervisor(
    path.join(paths.configDir, 'stack-pids.json'),
    paths.logDir,
    runner,
    logger
  )
  const stack = new NativeStackManager(paths, runner, supervisor, logger)
  serviceManager = new ServiceManager(stack, paths, app.getVersion(), sendProgress)
  try {
    remoteManager = await createDesktopRemote(
      path.join(paths.configDir, 'remote-access'),
      path.join(paths.runtimeDir, 'frontend/dist'),
      path.join(paths.runtimeSource, 'frontend/dist')
    )
  } catch {
    remoteInitializationError = '遠端元件或安全設定無法載入，請重新構建桌面程式；本機影片庫仍可使用'
  }
  powerMonitor.on('suspend', () => {
    void remoteManager?.suspend().catch(() => undefined)
  })
  powerMonitor.on('resume', () => {
    void remoteManager?.resume().catch(() => undefined)
  })
  let configurationError: Error | null = null
  try {
    settingsFile = paths.settingsFile
    activeConfig = await loadDesktopConfig(paths.settingsFile)
  } catch (error) {
    configurationError = error instanceof Error ? error : new Error(String(error))
  }

  Menu.setApplicationMenu(null)
  createTray()
  registerIpcHandlers()
  createSplashWindow()

  splashWindow?.webContents.once('did-finish-load', () => {
    if (configurationError) {
      sendProgress({
        stage: 'configuration',
        message: configurationError.message,
        state: 'error',
      })
    } else if (activeConfig) {
      void startServices()
    } else {
      splashWindow?.webContents.send('desktop:setup-required')
    }
  })
})

app.on('before-quit', (event) => {
  if (allowQuit) {
    return
  }
  event.preventDefault()
  if (shutdown.started) {
    return
  }
  destroyTray()
  shutdown.requestQuit(stopManagedServices)
})

app.on('window-all-closed', () => {
  app.quit()
})

function isTrustedWindowSender(
  event: Electron.IpcMainInvokeEvent,
  win: BrowserWindow | null
): boolean {
  return Boolean(
    win &&
      !win.isDestroyed() &&
      event.sender === win.webContents &&
      event.senderFrame === win.webContents.mainFrame
  )
}

function registerIpcHandlers(): void {
  ipcMain.handle('desktop:remote', async (event, action: unknown, payload: unknown = {}) => {
    if (!trustedRemoteSender(event, mainWindow)) throw new Error('遠端設定只能從桌面主視窗操作')
    if (!remoteManager || remoteInitializationError)
      throw new Error(remoteInitializationError || '遠端服務尚未就緒')
    if (
      typeof action !== 'string' ||
      action.length > 40 ||
      !payload ||
      typeof payload !== 'object' ||
      Array.isArray(payload) ||
      JSON.stringify(payload).length > 65536
    )
      throw new Error('遠端操作格式不正確')
    const parameters = payload as Record<string, unknown>
    const current = (await remoteManager.request('status')) as {
      settings?: Record<string, unknown>
    }
    if (!(await confirmRemoteAction(mainWindow!, action, parameters, current.settings)))
      throw new Error('已取消操作')
    return remoteManager.request(action, parameters)
  })
  ipcMain.handle('desktop:select-video-directory', async (event) => {
    if (!isTrustedWindowSender(event, splashWindow) && !isTrustedWindowSender(event, mainWindow)) {
      throw new Error('未授權的視窗請求')
    }
    const result = await dialog.showOpenDialog({
      properties: ['openDirectory', 'createDirectory'],
      title: `選擇 ${BRAND.name} 影片儲存目錄`,
    })
    return result.canceled ? null : (result.filePaths[0] ?? null)
  })

  ipcMain.handle('desktop:select-data-directory', async (event) => {
    if (!isTrustedWindowSender(event, splashWindow) && !isTrustedWindowSender(event, mainWindow)) {
      throw new Error('未授權的視窗請求')
    }
    const result = await dialog.showOpenDialog({
      properties: ['openDirectory'],
      title: `選擇既有 ${BRAND.name} 資料目錄（含 db/db.sqlite3）`,
    })
    return result.canceled ? null : (result.filePaths[0] ?? null)
  })

  ipcMain.handle('desktop:submit-setup', async (event, input: unknown) => {
    if (!isTrustedWindowSender(event, splashWindow)) {
      throw new Error('初始化設定只能從啟動畫面提交')
    }
    if (
      !input ||
      typeof input !== 'object' ||
      Array.isArray(input) ||
      typeof (input as Record<string, unknown>).videoDir !== 'string' ||
      typeof (input as Record<string, unknown>).password !== 'string' ||
      ((input as Record<string, unknown>).operatorUsername !== undefined &&
        typeof (input as Record<string, unknown>).operatorUsername !== 'string')
    ) {
      throw new Error('設定格式不正確')
    }
    const validatedInput = input as SetupInput
    activeConfig = await makeDesktopConfig(validatedInput)
    pendingPassword = validatedInput.password.trim() ? validatedInput.password : undefined
    persistConfigAfterStart = true
    await startServices()
  })

  ipcMain.handle('desktop:open-logs', async (event) => {
    if (event.sender !== splashWindow?.webContents || !logDirectory) {
      throw new Error('日誌只能從啟動畫面開啟')
    }
    const error = await shell.openPath(logDirectory)
    if (error) throw new Error(error)
  })

  ipcMain.handle('desktop:retry', async (event) => {
    if (!isTrustedWindowSender(event, splashWindow)) {
      throw new Error('重試啟動只能從啟動畫面觸發')
    }
    if (starting) return
    // Re-read configuration after an initial load failure so a corrected file can be retried.
    if (!activeConfig) activeConfig = await loadDesktopConfig(settingsFile)
    if (!activeConfig) {
      splashWindow?.webContents.send('desktop:setup-required')
      return
    }
    await startServices(true)
  })

  ipcMain.handle('desktop:restart', (event) => {
    if (!isTrustedWindowSender(event, splashWindow) && !isTrustedWindowSender(event, mainWindow)) {
      throw new Error('未授權的視窗請求')
    }
    if (shutdown.started) {
      return
    }
    destroyTray()
    shutdown.requestRestart(stopManagedServices)
    for (const window of BrowserWindow.getAllWindows()) {
      if (!window.isDestroyed()) {
        window.destroy()
      }
    }
  })

  ipcMain.handle('desktop:lan-get', (event) => {
    if (!isTrustedWindowSender(event, splashWindow) && !isTrustedWindowSender(event, mainWindow)) {
      throw new Error('未授權的視窗請求')
    }
    return currentLanAccessState()
  })
  ipcMain.handle('desktop:lan-set', async (event, enabled: unknown) => {
    if (!isTrustedWindowSender(event, splashWindow) && !isTrustedWindowSender(event, mainWindow)) {
      throw new Error('未授權的視窗請求')
    }
    if (!activeConfig || !settingsFile) {
      throw new Error('桌面設定尚未就緒')
    }
    activeConfig = { ...activeConfig, lanAccess: Boolean(enabled) }
    await saveDesktopConfig(settingsFile, activeConfig)
    return currentLanAccessState()
  })
  ipcMain.handle('desktop:window-get-state', (event) => {
    if (!isTrustedWindowSender(event, mainWindow)) {
      throw new Error('未授權的視窗請求')
    }
    return publishWindowChromeState()
  })

  ipcMain.handle('desktop:window-set-fullscreen', (event, enabled: unknown) => {
    if (!isTrustedWindowSender(event, mainWindow)) {
      throw new Error('未授權的視窗請求')
    }
    if (!mainWindow || mainWindow.isDestroyed()) {
      return publishWindowChromeState()
    }
    applyWindowFullscreen(mainWindow, enabled === true)
    publishWindowChromeState()
    return readWindowChromeState(mainWindow, mainWindowBorderless)
  })

  ipcMain.handle('desktop:window-set-borderless', (event, enabled: unknown) => {
    if (!isTrustedWindowSender(event, mainWindow)) {
      throw new Error('未授權的視窗請求')
    }
    const wantBorderless = enabled === true
    if (!mainWindow || mainWindow.isDestroyed()) {
      return publishWindowChromeState()
    }
    if (wantBorderless !== mainWindowBorderless) {
      mainWindowBorderless = wantBorderless
      applyWindowBorderless(mainWindow, wantBorderless, mainWindowTitleBarTheme)
    }
    publishWindowChromeState()
    return readWindowChromeState(mainWindow, mainWindowBorderless)
  })

  ipcMain.handle('desktop:window-set-titlebar-theme', (event, theme: unknown) => {
    if (!isTrustedWindowSender(event, mainWindow)) {
      throw new Error('未授權的視窗請求')
    }
    if (theme !== 'light' && theme !== 'dark') {
      throw new Error('無效的標題列主題')
    }
    mainWindowTitleBarTheme = theme
    if (mainWindow && !mainWindow.isDestroyed()) {
      applyWindowTitleBarTheme(mainWindow, theme, mainWindowBorderless)
    }
  })
}

function destroyTray(): void {
  tray?.destroy()
  tray = null
}

async function stopManagedServices(): Promise<void> {
  await remoteManager?.stop()
  if (serviceManager) await serviceManager.stop()
}

function createTray(): void {
  const iconPath = desktopIconPath() ?? path.join(__dirname, '..', 'renderer', 'icon.ico')
  tray = new Tray(iconPath)
  tray.setToolTip(BRAND.name)
  tray.setContextMenu(
    Menu.buildFromTemplate([
      {
        label: `顯示 ${BRAND.name}`,
        click: () => revealMainWindow(),
      },
      { type: 'separator' },
      {
        label: `結束 ${BRAND.name}`,
        click: () => app.quit(),
      },
    ])
  )
  tray.on('double-click', () => revealMainWindow())
}

function revealMainWindow(): void {
  const windows = BrowserWindow.getAllWindows()
  const target =
    mainWindow && windows.includes(mainWindow)
      ? mainWindow
      : splashWindow && windows.includes(splashWindow)
        ? splashWindow
        : null
  if (target) {
    try {
      if (target.isMinimized()) {
        target.restore()
      }
      target.show()
      target.focus()
    } catch {
      // A future activation can recreate a released native window.
    }
    return
  }
  if (activeConfig && !starting) {
    void createMainWindow(activeConfig.frontendPort).catch(() => undefined)
  }
}

function createSplashWindow(): void {
  splashWindow = new BrowserWindow({
    width: 520,
    height: 600,
    minWidth: 400,
    minHeight: 520,
    show: false,
    resizable: true,
    backgroundColor: '#10121b',
    titleBarStyle: 'hidden',
    titleBarOverlay: { color: '#10121b', symbolColor: '#9396ac', height: 40 },
    maximizable: false,
    icon: desktopIconPath(),
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      preload: path.join(__dirname, 'preload.js'),
      sandbox: true,
    },
  })
  const window = splashWindow
  window.once('closed', () => {
    if (splashWindow === window) {
      splashWindow = null
    }
  })
  hardenWindow(splashWindow, null)
  splashWindow.loadFile(path.join(__dirname, '..', 'renderer', 'splash.html'))
  splashWindow.once('ready-to-show', () => splashWindow?.show())
}

async function startServices(retry = false): Promise<void> {
  if (starting || !activeConfig || !serviceManager) {
    return
  }
  starting = true
  let openingMainWindow = false
  let serviceStartAttempted = false
  try {
    if (retry) await serviceManager.stop()
    serviceStartAttempted = true
    await serviceManager.start(activeConfig, pendingPassword, {
      persistConfig: persistConfigAfterStart,
    })
    pendingPassword = undefined
    persistConfigAfterStart = false
    try {
      await remoteManager?.prepareFrontend()
    } catch {
      remoteInitializationError = '遠端前端資源更新失敗，請確認桌面安裝檔完整；原本影片庫仍可使用'
    }
    openingMainWindow = true
    await createMainWindow(activeConfig.frontendPort)
    void remoteManager?.autoStart().catch(() => undefined)
    splashWindow?.close()
    splashWindow = null
  } catch (error) {
    // ServiceManager reports initialization failures; also surface cleanup/window failures.
    if (!serviceStartAttempted || openingMainWindow) {
      sendProgress({
        stage: openingMainWindow ? 'ready' : 'services',
        message: error instanceof Error ? error.message : String(error),
        state: 'error',
      })
    }
  } finally {
    starting = false
  }
}

function mainWindowWebPreferences(): Electron.WebPreferences {
  return {
    contextIsolation: true,
    nodeIntegration: false,
    sandbox: true,
    preload: path.join(__dirname, 'preload.js'),
  }
}

function desktopIconPath(): string | undefined {
  if (process.platform !== 'win32') {
    return undefined
  }
  if (app.isPackaged) {
    return path.join(process.resourcesPath, 'icon.ico')
  }
  return path.join(app.getAppPath(), 'build', 'icon.ico')
}

function attachMainWindowChromeListeners(window: BrowserWindow): void {
  window.on('enter-full-screen', () => publishWindowChromeState())
  window.on('leave-full-screen', () => publishWindowChromeState())
}

async function createMainWindow(frontendPort: number): Promise<void> {
  if (creatingMainWindow) {
    return
  }
  const windows = BrowserWindow.getAllWindows()
  const existing = mainWindow && windows.includes(mainWindow) ? mainWindow : null
  if (existing) {
    try {
      existing.show()
      existing.focus()
    } catch {
      // Fall through on a future activation after the native window is released.
    }
    return
  }

  creatingMainWindow = true
  const origin = `http://127.0.0.1:${frontendPort}`
  try {
    mainWindowBorderless = false
    mainWindowTitleBarTheme = 'dark'
    const windowOptions = buildMainWindowOptions(mainWindowWebPreferences())
    windowOptions.icon = desktopIconPath()
    mainWindow = new BrowserWindow(windowOptions)
    const window = mainWindow
    window.once('closed', () => {
      if (mainWindow === window) {
        mainWindow = null
      }
    })
    window.on('close', (event) => {
      if (!allowQuit) {
        event.preventDefault()
        window.hide()
        void remoteManager?.hidden().catch(() => undefined)
      }
    })
    hardenWindow(mainWindow, origin)
    attachMainWindowChromeListeners(mainWindow)
    try {
      await mainWindow.loadURL(origin)
    } catch (error) {
      mainWindow = null
      window.destroy()
      throw error
    }
    if (splashWindow && !splashWindow.isDestroyed()) {
      splashWindow.webContents.send('desktop:launch-ready')
      await new Promise((resolve) => setTimeout(resolve, 250))
    }
    mainWindow.show()
  } finally {
    creatingMainWindow = false
  }
}

function hardenWindow(window: BrowserWindow, allowedOrigin: string | null): void {
  const splashFileUrl = pathToFileURL(path.join(__dirname, '..', 'renderer', 'splash.html')).href
  window.webContents.session.setPermissionRequestHandler((_wc, _permission, callback) =>
    callback(false)
  )
  window.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('https://') || url.startsWith('http://')) {
      void shell.openExternal(url)
    }
    return { action: 'deny' }
  })
  window.webContents.on('will-navigate', (event, url) => {
    if (allowedOrigin && url.startsWith(`${allowedOrigin}/`)) {
      return
    }
    if (allowedOrigin && url === allowedOrigin) {
      return
    }
    if (!allowedOrigin && url === splashFileUrl) {
      return
    }
    event.preventDefault()
  })
}

function sendProgress(progress: StartupProgress): void {
  if (splashWindow && !splashWindow.isDestroyed()) {
    splashWindow.webContents.send('desktop:progress', progress)
  }
}

function currentLanAccessState(): LanAccessState {
  return readLanAccessState(activeConfig)
}

function publishWindowChromeState(): WindowChromeState {
  const state = readWindowChromeState(mainWindow, mainWindowBorderless)
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('desktop:window-state-changed', state)
  }
  return state
}

import { contextBridge, ipcRenderer } from 'electron'
import type {
  LanAccessState,
  SetupInput,
  StartupProgress,
  WindowChromeState,
  WindowTitleBarTheme,
} from './types.js'

contextBridge.exposeInMainWorld('nassavDesktop', {
  remote(action: string, payload: Record<string, unknown> = {}): Promise<unknown> {
    return ipcRenderer.invoke('desktop:remote', action, payload)
  },
  onLaunchReady(callback: () => void): () => void {
    const listener = (): void => callback()
    ipcRenderer.on('desktop:launch-ready', listener)
    return () => ipcRenderer.removeListener('desktop:launch-ready', listener)
  },
  openLogs(): Promise<void> {
    return ipcRenderer.invoke('desktop:open-logs')
  },
  onProgress(callback: (progress: StartupProgress) => void): () => void {
    const listener = (_event: Electron.IpcRendererEvent, progress: StartupProgress): void =>
      callback(progress)
    ipcRenderer.on('desktop:progress', listener)
    return () => ipcRenderer.removeListener('desktop:progress', listener)
  },
  onSetupRequired(callback: () => void): () => void {
    const listener = (): void => callback()
    ipcRenderer.on('desktop:setup-required', listener)
    return () => ipcRenderer.removeListener('desktop:setup-required', listener)
  },
  selectVideoDirectory(): Promise<string | null> {
    return ipcRenderer.invoke('desktop:select-video-directory')
  },
  selectDataDirectory(): Promise<string | null> {
    return ipcRenderer.invoke('desktop:select-data-directory')
  },
  submitSetup(input: SetupInput): Promise<void> {
    return ipcRenderer.invoke('desktop:submit-setup', input)
  },
  retry(): Promise<void> {
    return ipcRenderer.invoke('desktop:retry')
  },
  restartApp(): Promise<void> {
    return ipcRenderer.invoke('desktop:restart')
  },
  getWindowState(): Promise<WindowChromeState> {
    return ipcRenderer.invoke('desktop:window-get-state')
  },
  setWindowFullscreen(enabled: boolean): Promise<WindowChromeState> {
    return ipcRenderer.invoke('desktop:window-set-fullscreen', enabled)
  },
  setWindowBorderless(enabled: boolean): Promise<WindowChromeState> {
    return ipcRenderer.invoke('desktop:window-set-borderless', enabled)
  },
  setWindowTitleBarTheme(theme: WindowTitleBarTheme): Promise<void> {
    return ipcRenderer.invoke('desktop:window-set-titlebar-theme', theme)
  },
  getLanAccess(): Promise<LanAccessState> {
    return ipcRenderer.invoke('desktop:lan-get')
  },
  setLanAccess(enabled: boolean): Promise<LanAccessState> {
    return ipcRenderer.invoke('desktop:lan-set', enabled)
  },
  onWindowStateChanged(callback: (state: WindowChromeState) => void): () => void {
    const listener = (_event: Electron.IpcRendererEvent, state: WindowChromeState): void =>
      callback(state)
    ipcRenderer.on('desktop:window-state-changed', listener)
    return () => ipcRenderer.removeListener('desktop:window-state-changed', listener)
  },
})

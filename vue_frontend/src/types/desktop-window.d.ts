export interface WindowChromeState {
  available: boolean
  borderless: boolean
  fullscreen: boolean
}

export interface LanAccessState {
  saved: boolean | null
  active: boolean
  restartRequired: boolean
  urls: string[]
}

export interface NassavDesktopApi {
  getWindowState(): Promise<WindowChromeState>
  setWindowFullscreen(enabled: boolean): Promise<WindowChromeState>
  setWindowBorderless(enabled: boolean): Promise<WindowChromeState>
  onWindowStateChanged(callback: (state: WindowChromeState) => void): () => void
  restartApp?(): Promise<void>
  getLanAccess?(): Promise<LanAccessState>
  setLanAccess?(enabled: boolean): Promise<LanAccessState>
}

declare global {
  interface Window {
    nassavDesktop?: NassavDesktopApi & Record<string, unknown>
  }
}

export {}

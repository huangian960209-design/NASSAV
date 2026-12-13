export type StartupStage =
  | 'runtime'
  | 'configuration'
  | 'port'
  | 'build'
  | 'services'
  | 'operator'
  | 'health'
  | 'ready'

export interface StartupProgress {
  stage: StartupStage
  message: string
  state: 'running' | 'complete' | 'error'
}

export interface SetupInput {
  videoDir: string
  password: string
  operatorUsername?: string
  dataRoot?: string | null
}

export interface DesktopConfig {
  version: 1
  frontendPort: number
  operatorUsername: string
  videoDir: string
  /** Absolute path to an existing NASSAV data tree (e.g. repo deploy-data). */
  dataRoot?: string
  /** When set, the next launch binds the frontend gateway to the LAN. */
  lanAccess?: boolean
}

export interface LanAccessState {
  /** Saved preference. Null means the switch has never been set in desktop.json. */
  saved: boolean | null
  /** Whether this process is currently listening on the LAN. */
  active: boolean
  restartRequired: boolean
  urls: string[]
}

export interface RuntimePaths {
  appRoot: string
  configDir: string
  dataDir: string
  envFile: string
  logDir: string
  runtimeDir: string
  runtimeSource: string
  settingsFile: string
}

export interface CommandResult {
  exitCode: number
  stdout: string
  stderr: string
}

export interface CommandOptions {
  cwd: string
  env?: NodeJS.ProcessEnv
  timeoutMs?: number
}

export interface CommandRunner {
  run(command: string, args: string[], options: CommandOptions): Promise<CommandResult>
}

export type WindowTitleBarTheme = 'light' | 'dark'

export interface WindowChromeState {
  available: boolean
  borderless: boolean
  fullscreen: boolean
}

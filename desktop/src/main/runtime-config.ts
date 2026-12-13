import { randomBytes } from 'node:crypto'
import { access, copyFile, cp, mkdir, readFile, rm, symlink, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { DEFAULT_OPERATOR_USERNAME, LEGACY_RUNTIME_DIR_NAME } from './brand.js'
import type { DesktopConfig, RuntimePaths, SetupInput } from './types.js'

const SETTINGS_VERSION = 1
const DATA_DIRECTORIES = [
  'backup',
  'backup_sync',
  'celery_beat',
  'config',
  'db',
  'log',
  'ollama',
  'redis',
  'resource',
  'resource_backup',
]

export function createRuntimePaths(
  userDataPath: string,
  resourcesPath: string,
  appVersion: string,
  packaged: boolean
): RuntimePaths {
  const appRoot = path.join(userDataPath, LEGACY_RUNTIME_DIR_NAME)
  return {
    appRoot,
    configDir: path.join(appRoot, 'config'),
    dataDir: path.join(appRoot, 'data'),
    envFile: path.join(appRoot, 'config', '.env'),
    logDir: path.join(appRoot, 'logs'),
    runtimeDir: path.join(appRoot, 'runtime', appVersion),
    runtimeSource: packaged
      ? path.join(resourcesPath, 'runtime')
      : path.resolve(__dirname, '..', '..', 'build', 'native-runtime'),
    settingsFile: path.join(appRoot, 'config', 'desktop.json'),
  }
}

export function resolveDataDirectory(paths: RuntimePaths, config: DesktopConfig): string {
  if (config.dataRoot?.trim()) {
    return path.resolve(config.dataRoot.trim())
  }
  return paths.dataDir
}

export async function assertExistingDataRoot(dataRoot: string): Promise<void> {
  const resolved = path.resolve(dataRoot)
  if (!path.isAbsolute(resolved)) {
    throw new Error('既有資料目錄必須是絕對路徑。')
  }
  const database = path.join(resolved, 'db', 'db.sqlite3')
  try {
    await access(database)
  } catch {
    throw new Error(
      `找不到資料庫檔案。請選擇含有 db/db.sqlite3 的目錄（例如 Compose 的 deploy-data）。`
    )
  }
}

export async function validateSetupInput(input: SetupInput): Promise<void> {
  if (!path.isAbsolute(input.videoDir.trim())) {
    throw new Error('影片目錄必須是絕對路徑。')
  }
  const username = input.operatorUsername?.trim()
  if (username && (/\s/.test(username) || username.length > 150)) {
    throw new Error('管理員帳號不可包含空白且長度不可超過 150 字元。')
  }
  const importing = Boolean(input.dataRoot?.trim())
  if (importing) {
    await assertExistingDataRoot(input.dataRoot!.trim())
    if (input.password && input.password.length < 8) {
      throw new Error('若要重設管理員密碼，至少需要 8 個字元；否則請留空並使用既有密碼登入。')
    }
    return
  }
  if (input.password && input.password.length < 8) {
    throw new Error('管理員密碼至少需要 8 個字元；若要於軟體內設定請留空。')
  }
}

export async function makeDesktopConfig(input: SetupInput): Promise<DesktopConfig> {
  await validateSetupInput(input)
  const config: DesktopConfig = {
    version: SETTINGS_VERSION,
    frontendPort: 9780,
    operatorUsername: input.operatorUsername?.trim() || DEFAULT_OPERATOR_USERNAME,
    videoDir: path.resolve(input.videoDir),
  }
  if (input.dataRoot?.trim()) {
    config.dataRoot = path.resolve(input.dataRoot.trim())
  }
  return config
}

export async function loadDesktopConfig(settingsFile: string): Promise<DesktopConfig | null> {
  try {
    const raw = await readFile(settingsFile, 'utf8')
    const parsed = JSON.parse(raw) as Partial<DesktopConfig>
    if (
      parsed.version !== SETTINGS_VERSION ||
      typeof parsed.frontendPort !== 'number' ||
      typeof parsed.operatorUsername !== 'string' ||
      typeof parsed.videoDir !== 'string' ||
      (parsed.dataRoot !== undefined && typeof parsed.dataRoot !== 'string') ||
      (parsed.lanAccess !== undefined && typeof parsed.lanAccess !== 'boolean')
    ) {
      throw new Error('桌面設定格式不受支援。')
    }
    const config = parsed as DesktopConfig
    if (config.dataRoot) {
      config.dataRoot = path.resolve(config.dataRoot)
      await assertExistingDataRoot(config.dataRoot)
    }
    return config
  } catch (error) {
    if (isMissingFile(error)) {
      return null
    }
    throw error
  }
}

export async function saveDesktopConfig(
  settingsFile: string,
  config: DesktopConfig
): Promise<void> {
  await mkdir(path.dirname(settingsFile), { recursive: true })
  await writeFile(settingsFile, `${JSON.stringify(config, null, 2)}\n`, {
    encoding: 'utf8',
    mode: 0o600,
  })
}

export async function prepareRuntime(
  paths: RuntimePaths,
  config: DesktopConfig,
  appVersion: string
): Promise<void> {
  const dataDir = resolveDataDirectory(paths, config)
  await Promise.all([
    mkdir(paths.configDir, { recursive: true }),
    mkdir(paths.logDir, { recursive: true }),
    mkdir(config.videoDir, { recursive: true }),
    ...DATA_DIRECTORIES.map((directory) =>
      mkdir(path.join(dataDir, directory), { recursive: true })
    ),
  ])

  if (!(await exists(path.join(paths.runtimeDir, 'runtime-manifest.json')))) {
    await rm(paths.runtimeDir, { recursive: true, force: true })
    await mkdir(path.dirname(paths.runtimeDir), { recursive: true })
    await cp(paths.runtimeSource, paths.runtimeDir, {
      recursive: true,
    })
  }

  const configTarget = path.join(dataDir, 'config', 'config.yaml')
  if (!(await exists(configTarget))) {
    await copyFile(
      path.join(paths.runtimeDir, 'backend', 'app', 'config', 'desktop-config.example.yaml'),
      configTarget
    )
  }

  await updateDesktopYaml(configTarget, dataDir)
  await createDataJunctions(paths, dataDir)

  const existing = await readEnvironmentFile(paths.envFile)
  await writeFile(
    paths.envFile,
    renderEnvironment(
      config,
      dataDir,
      appVersion,
      existing.SECRET_KEY || randomBytes(32).toString('hex'),
      existing.NYXIA_XVIDEO_DIR || existing.NASSAV_XVIDEO_DIR || ''
    ),
    {
      encoding: 'utf8',
      mode: 0o600,
    }
  )
}

export function renderEnvironment(
  config: DesktopConfig,
  dataDir: string,
  appVersion: string,
  secretKey = randomBytes(32).toString('hex'),
  xvideoDir = ''
): string {
  const values: Record<string, string> = {
    SECRET_KEY: secretKey,
    NASSAV_DESKTOP_VERSION: appVersion,
    NASSAV_VIDEO_DIR: normalizeHostPath(config.videoDir),
    VIDEO_HOST_DIR: normalizeHostPath(config.videoDir),
    DATABASE_PATH: normalizeHostPath(path.join(dataDir, 'db', 'db.sqlite3')),
    NASSAV_RESOURCE_DIR: normalizeHostPath(path.join(dataDir, 'resource')),
    NASSAV_CONFIG_PATH: normalizeHostPath(path.join(dataDir, 'config', 'config.yaml')),
    REDIS_URL: 'redis://127.0.0.1:6379/0',
    DB_ENGINE: 'sqlite',
    ALLOWED_HOSTS: 'localhost,127.0.0.1',
    NASSAV_OPERATOR_USERNAME: config.operatorUsername,
    NASSAV_SECURE_COOKIES: 'false',
    CSRF_TRUSTED_ORIGINS: `http://127.0.0.1:${config.frontendPort},http://localhost:${config.frontendPort}`,
    NASSAV_BYPARR_CONTAINERIZED: 'false',
    OLLAMA_URL: '',
  }
  if (xvideoDir.trim()) {
    values.NASSAV_XVIDEO_DIR = normalizeHostPath(xvideoDir)
  }
  return `${Object.entries(values)
    .map(([key, value]) => `${key}=${quoteEnv(value)}`)
    .join('\n')}\n`
}

export async function readEnvironmentFile(filename: string): Promise<Record<string, string>> {
  try {
    const content = await readFile(filename, 'utf8')
    return Object.fromEntries(
      content
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter((line) => line && !line.startsWith('#') && line.includes('='))
        .map((line) => {
          const separator = line.indexOf('=')
          const key = line.slice(0, separator)
          const raw = line.slice(separator + 1).trim()
          const value =
            raw.startsWith('"') && raw.endsWith('"')
              ? raw.slice(1, -1).replaceAll('\\"', '"').replaceAll('\\\\', '\\')
              : raw
          return [key, value]
        })
    )
  } catch (error) {
    if (isMissingFile(error)) {
      return {}
    }
    throw error
  }
}

async function createDataJunctions(paths: RuntimePaths, dataDir: string): Promise<void> {
  const appDir = path.join(paths.runtimeDir, 'backend', 'app')
  for (const directory of [
    'backup',
    'backup_sync',
    'celery_beat',
    'config',
    'log',
    'resource_backup',
  ]) {
    const link = path.join(appDir, directory)
    const target = path.join(dataDir, directory)
    await mkdir(target, { recursive: true })
    await rm(link, { recursive: true, force: true })
    await symlink(target, link, 'junction')
  }
}

async function updateDesktopYaml(filename: string, dataDir: string): Promise<void> {
  const backupPath = normalizeHostPath(path.join(dataDir, 'backup_sync'))
  const current = await readFile(filename, 'utf8')
  const updated = current
    .replaceAll('http://byparr:8191', 'http://127.0.0.1:8192')
    .replace(/^BackupPath:.*$/m, `BackupPath: ${JSON.stringify(backupPath)}`)
    .replaceAll('http://host.docker.internal:11434', 'http://127.0.0.1:11434')
  if (updated !== current) {
    await writeFile(filename, updated, 'utf8')
  }
}

function normalizeHostPath(value: string): string {
  return path.resolve(value).replaceAll('\\', '/')
}

function quoteEnv(value: string): string {
  return `"${value.replaceAll('\\', '\\\\').replaceAll('"', '\\"')}"`
}

async function exists(filename: string): Promise<boolean> {
  try {
    await access(filename)
    return true
  } catch {
    return false
  }
}

function isMissingFile(error: unknown): boolean {
  return (
    error instanceof Error && 'code' in error && (error as NodeJS.ErrnoException).code === 'ENOENT'
  )
}

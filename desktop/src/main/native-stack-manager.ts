import { access, copyFile } from 'node:fs/promises'
import net from 'node:net'
import os from 'node:os'
import path from 'node:path'
import type { FileLogger } from './command-runner.js'
import { LocalGateway } from './local-gateway.js'
import type { ProcessSupervisor } from './process-supervisor.js'
import { readEnvironmentFile, resolveDataDirectory } from './runtime-config.js'
import type {
  CommandResult,
  CommandRunner,
  DesktopConfig,
  LanAccessState,
  RuntimePaths,
} from './types.js'

const REQUIRED_PORTS = [6379, 8192, 9790, 9780]

/**
 * Opt-in LAN access (e.g. iPhone Safari on the same Wi-Fi): set NASSAV_LAN_ACCESS=1
 * before launching NASSAV. Only the frontend gateway (9780) listens on 0.0.0.0;
 * the API, Redis and Byparr stay on 127.0.0.1 and all data still needs login.
 */
export function lanAccessEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  const raw = env.NYXIA_LAN_ACCESS ?? env.NASSAV_LAN_ACCESS ?? ''
  return ['1', 'true', 'yes'].includes(raw.trim().toLowerCase())
}

/** Apply an explicit desktop.json choice. An omitted preference leaves the process environment alone. */
export function applyConfiguredLanAccess(
  config: Pick<DesktopConfig, 'lanAccess'>,
  env: NodeJS.ProcessEnv = process.env
): void {
  if (typeof config.lanAccess !== 'boolean') return
  const flag = config.lanAccess ? '1' : '0'
  env.NYXIA_LAN_ACCESS = flag
  env.NASSAV_LAN_ACCESS = flag
}

export function readLanAccessState(
  config: Pick<DesktopConfig, 'lanAccess' | 'frontendPort'> | null,
  env: NodeJS.ProcessEnv = process.env
): LanAccessState {
  const saved = typeof config?.lanAccess === 'boolean' ? config.lanAccess : null
  const active = lanAccessEnabled(env)
  const port = config?.frontendPort ?? 9780
  return {
    saved,
    active,
    restartRequired: saved !== null && saved !== active,
    urls: lanIPv4Addresses().map((ip) => `http://${ip}:${port}`),
  }
}

function isPrivateIPv4(address: string): boolean {
  return (
    /^10\./.test(address) ||
    /^192\.168\./.test(address) ||
    /^172\.(1[6-9]|2\d|3[01])\./.test(address)
  )
}

export function lanIPv4Addresses(): string[] {
  return Object.values(os.networkInterfaces())
    .flat()
    .filter((item): item is os.NetworkInterfaceInfo => Boolean(item))
    .filter((item) => item.family === 'IPv4' && !item.internal && isPrivateIPv4(item.address))
    .map((item) => item.address)
}

export class NativeStackManager {
  private gateway: LocalGateway | null = null
  private environment: NodeJS.ProcessEnv | null = null

  constructor(
    private readonly paths: RuntimePaths,
    private readonly runner: CommandRunner,
    private readonly supervisor: ProcessSupervisor,
    private readonly logger: FileLogger
  ) {}

  async assertRuntimeReady(): Promise<void> {
    for (const filename of this.requiredFiles()) {
      try {
        await access(filename)
      } catch {
        throw new Error(`內嵌執行環境不完整：缺少 ${filename}`)
      }
    }
  }

  async validateConfiguration(): Promise<void> {
    const manifest = path.join(this.paths.runtimeDir, 'runtime-manifest.json')
    try {
      await access(manifest)
    } catch {
      throw new Error('找不到原生 runtime manifest，請重新安裝 Nyxia。')
    }
  }

  async assertPortsAvailable(): Promise<void> {
    await this.supervisor.stopRecordedProcesses()
    const occupied: number[] = []
    for (const port of REQUIRED_PORTS) {
      if (!(await isPortAvailable(port))) {
        occupied.push(port)
      }
    }
    if (occupied.length) {
      throw new Error(
        `下列連接埠已被其他程式占用：${occupied.join(', ')}。請先關閉舊版 Nyxia / NASSAV、Redis 或開發服務。`
      )
    }
  }

  async start(config: DesktopConfig): Promise<void> {
    applyConfiguredLanAccess(config)
    this.environment = await this.buildEnvironment(config)
    const dataDir = resolveDataDirectory(this.paths, config)
    await this.supervisor.start({
      name: 'redis',
      command: this.redisExecutable(),
      args: ['--bind', '127.0.0.1', '--port', '6379', '--dir', '.', '--appendonly', 'yes'],
      cwd: path.join(dataDir, 'redis'),
      env: this.environment,
    })
    await waitForPort(6379, 30_000, 'Redis')

    await this.runBackend(['manage.py', 'migrate', '--noinput'], 120_000)

    await this.supervisor.start({
      name: 'byparr',
      command: this.byparrPython(),
      args: ['main.py'],
      cwd: path.join(this.paths.runtimeDir, 'byparr', 'app'),
      env: {
        ...this.environment,
        HOST: '127.0.0.1',
        PORT: '8192',
        INVISIBLE_PLAYWRIGHT_CACHE_DIR: path.join(this.paths.runtimeDir, 'byparr', 'browser-cache'),
      },
    })
    await waitForPort(8192, 120_000, 'Byparr')

    await this.supervisor.start({
      name: 'api',
      command: this.backendPython(),
      args: [
        '-m',
        'uvicorn',
        'django_project.asgi:application',
        '--host',
        '127.0.0.1',
        '--port',
        '9790',
      ],
      cwd: this.backendApp(),
      env: this.environment,
    })

    const workerArgs = [
      '-m',
      'celery',
      '-A',
      'django_project',
      'worker',
      '-l',
      'INFO',
      '-c',
      '1',
      '--prefetch-multiplier=1',
      '--pool=solo',
    ]
    for (const queue of ['default', 'scrape', 'download']) {
      await this.supervisor.start({
        name: `worker-${queue}`,
        command: this.backendPython(),
        args: [...workerArgs, '-Q', queue, '-n', `${queue}@%h`],
        cwd: this.backendApp(),
        env: this.environment,
      })
    }

    this.gateway = new LocalGateway(
      path.join(this.paths.runtimeDir, 'frontend', 'dist'),
      config.frontendPort,
      'http://127.0.0.1:9790',
      path.join(this.paths.configDir, 'saved-playback-queues.import.json'),
      lanAccessEnabled() ? '0.0.0.0' : '127.0.0.1'
    )
    await this.gateway.start()
    if (lanAccessEnabled()) {
      await this.logger.write(
        `LAN access enabled: ${lanIPv4Addresses()
          .map((ip) => `http://${ip}:${config.frontendPort}`)
          .join(', ')}`
      )
    }
  }

  async bootstrapOperator(username: string, password: string): Promise<void> {
    const script = [
      'from django.contrib.auth import get_user_model',
      'User = get_user_model()',
      `user, _ = User.objects.get_or_create(username=${JSON.stringify(username)})`,
      "user.set_password(__import__('os').environ['NASSAV_BOOTSTRAP_PASSWORD'])",
      'user.is_staff = True',
      'user.is_superuser = True',
      'user.save()',
    ].join('; ')
    await this.runBackend(['manage.py', 'shell', '-c', script], 60_000, {
      NASSAV_BOOTSTRAP_PASSWORD: password,
    })
  }

  async waitUntilReady(frontendPort: number, timeoutMs = 5 * 60_000): Promise<void> {
    const deadline = Date.now() + timeoutMs
    let lastError = ''
    while (Date.now() < deadline) {
      try {
        const requiredProcesses = [
          'redis',
          'byparr',
          'api',
          'worker-default',
          'worker-scrape',
          'worker-download',
        ]
        const missing = requiredProcesses.filter((name) => !this.supervisor.isRunning(name))
        if (
          missing.length === 0 &&
          (await endpointResponds('http://127.0.0.1:9790/healthz')) &&
          (await endpointResponds(`http://127.0.0.1:${frontendPort}/nassav/api/auth/session`))
        ) {
          return
        }
        lastError = missing.length ? `未執行：${missing.join(', ')}` : 'API 或前端尚未回應'
      } catch (error) {
        lastError = error instanceof Error ? error.message : String(error)
      }
      await delay(1_000)
    }
    throw new Error(`等待原生服務就緒逾時。${lastError ? ` ${lastError}` : ''}`)
  }

  async stop(): Promise<void> {
    await this.gateway?.stop()
    this.gateway = null
    await this.supervisor.stopAll([
      'worker-download',
      'worker-scrape',
      'worker-default',
      'api',
      'byparr',
      'redis',
    ])
  }

  private async buildEnvironment(config: DesktopConfig): Promise<NodeJS.ProcessEnv> {
    const dataDir = resolveDataDirectory(this.paths, config)
    const persisted = await readEnvironmentFile(this.paths.envFile)
    const caBundle = path.join(this.paths.configDir, 'cacert.pem')
    await copyFile(
      path.join(
        this.paths.runtimeDir,
        'backend',
        'python',
        'Lib',
        'site-packages',
        'certifi',
        'cacert.pem'
      ),
      caBundle
    )
    const lanHosts = lanAccessEnabled() ? lanIPv4Addresses() : []
    return {
      ...persisted,
      PYTHONUTF8: '1',
      PYTHONIOENCODING: 'utf-8',
      DEBUG: 'false',
      ALLOWED_HOSTS: ['localhost', '127.0.0.1', ...lanHosts].join(','),
      CSRF_TRUSTED_ORIGINS: ['127.0.0.1', 'localhost', ...lanHosts]
        .map((host) => `http://${host}:${config.frontendPort}`)
        .join(','),
      NASSAV_OPERATOR_USERNAME: config.operatorUsername,
      NASSAV_SECURE_COOKIES: 'false',
      REDIS_URL: 'redis://127.0.0.1:6379/0',
      DB_ENGINE: 'sqlite',
      DATABASE_PATH: path.join(dataDir, 'db', 'db.sqlite3'),
      NASSAV_RESOURCE_DIR: path.join(dataDir, 'resource'),
      NASSAV_VIDEO_DIR: config.videoDir,
      VIDEO_HOST_DIR: config.videoDir,
      NASSAV_CONFIG_PATH: path.join(dataDir, 'config', 'config.yaml'),
      NASSAV_ENV_PATH: this.paths.envFile,
      NASSAV_BYPARR_CONTAINERIZED: 'false',
      CURL_CA_BUNDLE: caBundle,
      OLLAMA_URL: '',
      NO_PROXY: 'localhost,127.0.0.1',
      no_proxy: 'localhost,127.0.0.1',
      PATH: [
        path.join(this.paths.runtimeDir, 'tools'),
        path.join(this.paths.runtimeDir, 'backend', 'python'),
        process.env.PATH ?? '',
      ].join(path.delimiter),
    }
  }

  private async runBackend(
    args: string[],
    timeoutMs: number,
    env?: NodeJS.ProcessEnv
  ): Promise<void> {
    const result = await this.runner.run(this.backendPython(), args, {
      cwd: this.backendApp(),
      env: { ...this.environment, ...env },
      timeoutMs,
    })
    assertSuccess(result, `後端命令失敗：${args.slice(0, 3).join(' ')}`)
  }

  private requiredFiles(): string[] {
    return [
      this.backendPython(),
      path.join(this.backendApp(), 'manage.py'),
      this.redisExecutable(),
      this.byparrPython(),
      path.join(this.paths.runtimeDir, 'byparr', 'app', 'main.py'),
      path.join(this.paths.runtimeDir, 'tools', 'ffmpeg.exe'),
      path.join(this.backendApp(), 'tools', 'N_m3u8DL-RE.exe'),
      path.join(this.paths.runtimeDir, 'frontend', 'dist', 'index.html'),
    ]
  }

  private backendPython(): string {
    return path.join(this.paths.runtimeDir, 'backend', 'python', 'python.exe')
  }

  private backendApp(): string {
    return path.join(this.paths.runtimeDir, 'backend', 'app')
  }

  private byparrPython(): string {
    return path.join(this.paths.runtimeDir, 'byparr', 'python', 'python.exe')
  }

  private redisExecutable(): string {
    return path.join(this.paths.runtimeDir, 'redis', 'redis-server.exe')
  }
}

function assertSuccess(result: CommandResult, message: string): void {
  if (result.exitCode !== 0) {
    const detail = (result.stderr || result.stdout).trim().slice(-1_500)
    throw new Error(`${message}${detail ? `：${detail}` : ''}`)
  }
}

async function endpointResponds(url: string): Promise<boolean> {
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(4_000) })
    return response.ok
  } catch {
    return false
  }
}

function isPortAvailable(port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const server = net.createServer()
    server.once('error', () => resolve(false))
    server.once('listening', () => {
      server.close(() => resolve(true))
    })
    server.listen(port, '127.0.0.1')
  })
}

function waitForPort(port: number, timeoutMs: number, name: string): Promise<void> {
  const deadline = Date.now() + timeoutMs
  return new Promise((resolve, reject) => {
    const probe = (): void => {
      const socket = net.createConnection({ host: '127.0.0.1', port })
      socket.once('connect', () => {
        socket.destroy()
        resolve()
      })
      socket.once('error', () => {
        socket.destroy()
        if (Date.now() >= deadline) {
          reject(new Error(`${name} 未能在期限內啟動。`))
        } else {
          setTimeout(probe, 300)
        }
      })
    }
    probe()
  })
}

function delay(milliseconds: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, milliseconds))
}

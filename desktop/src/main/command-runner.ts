import { spawn } from 'node:child_process'
import { appendFile, mkdir, rename, rm, stat } from 'node:fs/promises'
import path from 'node:path'
import type { CommandOptions, CommandResult, CommandRunner } from './types.js'

const MAX_CAPTURE_BYTES = 2 * 1024 * 1024
const MAX_LOG_BYTES = 5 * 1024 * 1024

export class FileLogger {
  private readonly filename: string

  constructor(logDir: string) {
    this.filename = path.join(logDir, 'desktop.log')
  }

  async write(message: string): Promise<void> {
    await mkdir(path.dirname(this.filename), { recursive: true })
    await this.rotateIfNeeded()
    const sanitized = redactSecrets(message)
    await appendFile(this.filename, `[${new Date().toISOString()}] ${sanitized}\n`, 'utf8')
  }

  private async rotateIfNeeded(): Promise<void> {
    try {
      const details = await stat(this.filename)
      if (details.size >= MAX_LOG_BYTES) {
        await rm(`${this.filename}.1`, { force: true })
        await rename(this.filename, `${this.filename}.1`)
      }
    } catch {
      // The log does not exist yet.
    }
  }
}

export class SpawnCommandRunner implements CommandRunner {
  constructor(private readonly logger: FileLogger) {}

  async run(command: string, args: string[], options: CommandOptions): Promise<CommandResult> {
    await this.logger.write(`執行：${command} ${args.join(' ')}`)
    return new Promise((resolve, reject) => {
      const child = spawn(command, args, {
        cwd: options.cwd,
        env: { ...process.env, ...options.env },
        shell: false,
        windowsHide: true,
      })
      let stdout = ''
      let stderr = ''
      let timedOut = false
      const timeout = options.timeoutMs
        ? setTimeout(() => {
            timedOut = true
            child.kill()
          }, options.timeoutMs)
        : null

      child.stdout.on('data', (chunk: Buffer) => {
        stdout = appendBounded(stdout, chunk.toString())
      })
      child.stderr.on('data', (chunk: Buffer) => {
        stderr = appendBounded(stderr, chunk.toString())
      })
      child.once('error', (error) => {
        if (timeout) {
          clearTimeout(timeout)
        }
        reject(error)
      })
      child.once('close', (exitCode) => {
        if (timeout) {
          clearTimeout(timeout)
        }
        void this.logger.write(`結束 (${exitCode ?? -1})：${stderr || stdout || '無輸出'}`)
        if (timedOut) {
          reject(new Error(`命令執行超過 ${options.timeoutMs}ms。`))
          return
        }
        resolve({
          exitCode: exitCode ?? -1,
          stdout,
          stderr,
        })
      })
    })
  }
}

function appendBounded(current: string, addition: string): string {
  const combined = current + addition
  return combined.length > MAX_CAPTURE_BYTES ? combined.slice(-MAX_CAPTURE_BYTES) : combined
}

export function redactSecrets(value: string): string {
  return value
    .replace(
      /(SECRET_KEY|PASSWORD|TOKEN|COOKIE)(["']?\s*[:=]\s*["']?)[^\s"',]+/gi,
      '$1$2[REDACTED]'
    )
    .replace(/DJANGO_SUPERUSER_PASSWORD=[^\s]+/gi, 'DJANGO_SUPERUSER_PASSWORD=[REDACTED]')
}

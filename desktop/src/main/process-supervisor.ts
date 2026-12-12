import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process'
import { createWriteStream, type WriteStream } from 'node:fs'
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import path from 'node:path'
import type { FileLogger } from './command-runner.js'
import type { CommandRunner } from './types.js'

export interface ManagedProcessSpec {
  name: string
  command: string
  args: string[]
  cwd: string
  env: NodeJS.ProcessEnv
  restartLimit?: number
}

interface ManagedProcess {
  child: ChildProcessWithoutNullStreams
  log: WriteStream
  restarts: number
  spec: ManagedProcessSpec
}

export class ProcessSupervisor {
  private readonly processes = new Map<string, ManagedProcess>()
  private stopping = false

  constructor(
    private readonly pidFile: string,
    private readonly logDir: string,
    private readonly runner: CommandRunner,
    private readonly logger: FileLogger
  ) {}

  async start(spec: ManagedProcessSpec): Promise<void> {
    const existing = this.processes.get(spec.name)
    if (existing?.child.exitCode === null) {
      return
    }
    await mkdir(this.logDir, { recursive: true })
    await this.spawnManaged(spec, existing?.restarts ?? 0)
  }

  isRunning(name: string): boolean {
    const managed = this.processes.get(name)
    return managed?.child.exitCode === null && !managed.child.killed
  }

  runningNames(): string[] {
    return [...this.processes.entries()]
      .filter(([, managed]) => managed.child.exitCode === null)
      .map(([name]) => name)
  }

  async stopAll(order: string[]): Promise<void> {
    this.stopping = true
    for (const name of order) {
      await this.stop(name)
    }
    for (const name of [...this.processes.keys()]) {
      await this.stop(name)
    }
    await rm(this.pidFile, { force: true })
  }

  async stopRecordedProcesses(): Promise<void> {
    try {
      const records = JSON.parse(await readFile(this.pidFile, 'utf8')) as Array<{
        pid: number
      }>
      for (const record of records) {
        if (Number.isInteger(record.pid) && record.pid > 0) {
          await this.killTree(record.pid)
        }
      }
      await rm(this.pidFile, { force: true })
    } catch (error) {
      if (!isMissingFile(error)) {
        await this.logger.write(`無法清理先前 PID：${String(error)}`)
      }
    }
  }

  private async spawnManaged(spec: ManagedProcessSpec, restarts: number): Promise<void> {
    const log = createWriteStream(path.join(this.logDir, `${spec.name}.log`), {
      flags: 'a',
      encoding: 'utf8',
    })
    const child = spawn(spec.command, spec.args, {
      cwd: spec.cwd,
      env: { ...process.env, ...spec.env },
      shell: false,
      windowsHide: true,
    })
    const managed: ManagedProcess = { child, log, restarts, spec }
    this.processes.set(spec.name, managed)
    child.stdout.pipe(log, { end: false })
    child.stderr.pipe(log, { end: false })

    await new Promise<void>((resolve, reject) => {
      child.once('spawn', resolve)
      child.once('error', reject)
    })
    await this.persistPids()
    await this.logger.write(`已啟動 ${spec.name} (PID ${child.pid ?? 'unknown'})`)

    child.once('exit', (code, signal) => {
      log.write(`\n[desktop] process exited code=${code ?? 'null'} signal=${signal ?? 'null'}\n`)
      log.end()
      if (this.stopping || this.processes.get(spec.name) !== managed) {
        return
      }
      const nextRestart = restarts + 1
      const limit = spec.restartLimit ?? 2
      if (nextRestart > limit) {
        void this.logger.write(`${spec.name} 已超過重新啟動上限。`)
        return
      }
      void this.logger.write(`${spec.name} 意外結束，準備第 ${nextRestart} 次重啟。`)
      setTimeout(
        () => {
          if (!this.stopping) {
            void this.spawnManaged(spec, nextRestart)
          }
        },
        Math.min(1_000 * 2 ** (nextRestart - 1), 8_000)
      )
    })
  }

  private async stop(name: string): Promise<void> {
    const managed = this.processes.get(name)
    if (!managed) {
      return
    }
    this.processes.delete(name)
    if (managed.child.pid && managed.child.exitCode === null) {
      await this.killTree(managed.child.pid)
    }
    managed.log.end()
    await this.persistPids()
  }

  private async killTree(pid: number): Promise<void> {
    const result = await this.runner.run('taskkill.exe', ['/PID', String(pid), '/T', '/F'], {
      cwd: this.logDir,
      timeoutMs: 20_000,
    })
    if (
      result.exitCode !== 0 &&
      !/not found|找不到|不存在/i.test(`${result.stdout}\n${result.stderr}`)
    ) {
      await this.logger.write(`停止 PID ${pid} 失敗：${result.stderr}`)
    }
  }

  private async persistPids(): Promise<void> {
    await mkdir(path.dirname(this.pidFile), { recursive: true })
    const records = [...this.processes.values()]
      .filter((managed) => managed.child.pid && managed.child.exitCode === null)
      .map((managed) => ({
        name: managed.spec.name,
        pid: managed.child.pid,
        command: managed.spec.command,
      }))
    await writeFile(this.pidFile, `${JSON.stringify(records, null, 2)}\n`)
  }
}

function isMissingFile(error: unknown): boolean {
  return (
    error instanceof Error && 'code' in error && (error as NodeJS.ErrnoException).code === 'ENOENT'
  )
}

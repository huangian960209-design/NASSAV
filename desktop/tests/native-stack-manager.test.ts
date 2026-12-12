import assert from 'node:assert/strict'
import { mkdtemp } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { FileLogger } from '../src/main/command-runner.js'
import {
  applyConfiguredLanAccess,
  lanAccessEnabled,
  NativeStackManager,
  readLanAccessState,
} from '../src/main/native-stack-manager.js'
import type { ProcessSupervisor } from '../src/main/process-supervisor.js'
import type {
  CommandOptions,
  CommandResult,
  CommandRunner,
  RuntimePaths,
} from '../src/main/types.js'

class NoopRunner implements CommandRunner {
  async run(command: string, args: string[], options: CommandOptions): Promise<CommandResult> {
    void command
    void args
    void options
    return { exitCode: 0, stdout: '', stderr: '' }
  }
}

const stoppedSupervisor = {
  isRunning: () => false,
  stopRecordedProcesses: async () => undefined,
  stopAll: async () => undefined,
} as unknown as ProcessSupervisor

test('reports a missing bundled runtime file', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'nassav-native-stack-'))
  const paths = makePaths(root)
  const manager = new NativeStackManager(
    paths,
    new NoopRunner(),
    stoppedSupervisor,
    new FileLogger(paths.logDir)
  )
  await assert.rejects(manager.assertRuntimeReady(), /內嵌執行環境不完整/)
})

test('explicit lan preference overrides the process environment', () => {
  const env = { NASSAV_LAN_ACCESS: '1' }
  applyConfiguredLanAccess({}, env)
  assert.equal(lanAccessEnabled(env), true)

  applyConfiguredLanAccess({ lanAccess: false }, env)
  assert.equal(lanAccessEnabled(env), false)
  assert.equal(
    readLanAccessState({ lanAccess: false, frontendPort: 9780 }, env).restartRequired,
    false
  )

  applyConfiguredLanAccess({ lanAccess: true }, env)
  const pending = readLanAccessState({ lanAccess: false, frontendPort: 9780 }, env)
  assert.equal(pending.active, true)
  assert.equal(pending.restartRequired, true)
})

test('native health polling has a bounded timeout', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'nassav-native-health-'))
  const paths = makePaths(root)
  const manager = new NativeStackManager(
    paths,
    new NoopRunner(),
    stoppedSupervisor,
    new FileLogger(paths.logDir)
  )
  await assert.rejects(manager.waitUntilReady(9780, 1), /等待原生服務就緒逾時/)
})

function makePaths(root: string): RuntimePaths {
  return {
    appRoot: root,
    configDir: path.join(root, 'config'),
    dataDir: path.join(root, 'data'),
    envFile: path.join(root, 'config', '.env'),
    logDir: path.join(root, 'logs'),
    runtimeDir: path.join(root, 'runtime'),
    runtimeSource: path.join(root, 'source'),
    settingsFile: path.join(root, 'config', 'desktop.json'),
  }
}

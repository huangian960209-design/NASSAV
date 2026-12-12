import path from 'node:path'
import { fileURLToPath } from 'node:url'

const scriptDir = path.dirname(fileURLToPath(import.meta.url))
const desktopDir = path.resolve(scriptDir, '..')
const localAppData = process.env.LOCALAPPDATA
if (!localAppData) {
  throw new Error('LOCALAPPDATA is required')
}

const { FileLogger, SpawnCommandRunner } = await import('../dist/main/command-runner.js')
const { NativeStackManager } = await import('../dist/main/native-stack-manager.js')
const { ProcessSupervisor } = await import('../dist/main/process-supervisor.js')
const { createRuntimePaths, prepareRuntime, readEnvironmentFile } =
  await import('../dist/main/runtime-config.js')

const version = '0.2.0'
const paths = createRuntimePaths(localAppData, path.join(desktopDir, 'build'), version, false)
const existing = await readEnvironmentFile(paths.envFile)
const config = {
  version: 1,
  frontendPort: 9780,
  operatorUsername: existing.NASSAV_OPERATOR_USERNAME || 'nassav',
  videoDir: existing.NASSAV_VIDEO_DIR || path.join(paths.dataDir, 'video'),
}
const logger = new FileLogger(paths.logDir)
const runner = new SpawnCommandRunner(logger)
const supervisor = new ProcessSupervisor(
  path.join(paths.configDir, 'stack-pids.json'),
  paths.logDir,
  runner,
  logger
)
const stack = new NativeStackManager(paths, runner, supervisor, logger)

try {
  await prepareRuntime(paths, config, version)
  await stack.assertRuntimeReady()
  await stack.validateConfiguration()
  await stack.assertPortsAvailable()
  await stack.start(config)
  await stack.waitUntilReady(config.frontendPort, 180_000)
  const response = await fetch(`http://127.0.0.1:${config.frontendPort}/nassav/api/auth/session`)
  if (!response.ok) {
    throw new Error(`session endpoint returned ${response.status}`)
  }
  console.log('native-stack-smoke-ok')
} finally {
  await stack.stop()
}

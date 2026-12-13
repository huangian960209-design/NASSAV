import assert from 'node:assert/strict'
import { mkdtemp, mkdir, readFile, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import {
  assertExistingDataRoot,
  createRuntimePaths,
  loadDesktopConfig,
  makeDesktopConfig,
  prepareRuntime,
  renderEnvironment,
  resolveDataDirectory,
  saveDesktopConfig,
  validateSetupInput,
} from '../src/main/runtime-config.js'

test('validates setup input and creates a stable desktop config', async () => {
  await assert.rejects(
    () => validateSetupInput({ videoDir: 'relative', password: '12345678' }),
    /絕對路徑/
  )
  await assert.rejects(
    () =>
      validateSetupInput({
        videoDir: path.resolve('videos'),
        password: 'short',
      }),
    /8 個字元/
  )

  const config = await makeDesktopConfig({
    videoDir: path.resolve('videos'),
    password: 'long-enough',
  })
  assert.equal(config.frontendPort, 9780)
  assert.equal(config.operatorUsername, 'nassav')

  const deferredConfig = await makeDesktopConfig({
    videoDir: path.resolve('videos'),
    operatorUsername: 'alice',
    password: '',
  })
  assert.equal(deferredConfig.operatorUsername, 'alice')
})

test('persists and loads desktop settings', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'nassav-config-'))
  const settings = path.join(root, 'config', 'desktop.json')
  const config = await makeDesktopConfig({
    videoDir: path.join(root, 'videos'),
    password: 'long-enough',
  })

  assert.equal(await loadDesktopConfig(settings), null)
  await saveDesktopConfig(settings, config)
  assert.deepEqual(await loadDesktopConfig(settings), config)

  await saveDesktopConfig(settings, { ...config, lanAccess: true })
  assert.equal((await loadDesktopConfig(settings))?.lanAccess, true)
})

test('renders a native environment without storing the password', async () => {
  const config = await makeDesktopConfig({
    videoDir: 'C:\\Media Library',
    password: 'not-written',
  })
  const rendered = renderEnvironment(config, 'C:\\NASSAV Data', '0.2.0', 'fixed-secret')

  assert.match(rendered, /SECRET_KEY="fixed-secret"/)
  assert.match(rendered, /DATABASE_PATH="C:\/NASSAV Data\/db\/db.sqlite3"/)
  assert.match(rendered, /NASSAV_VIDEO_DIR="C:\/Media Library"/)
  assert.doesNotMatch(rendered, /NASSAV_XVIDEO_DIR/)
  const withXvideo = renderEnvironment(
    config,
    'C:\\NASSAV Data',
    '0.2.0',
    'fixed-secret',
    'E:\\X Videos'
  )
  assert.match(withXvideo, /NASSAV_XVIDEO_DIR="E:\/X Videos"/)
  assert.match(rendered, /CSRF_TRUSTED_ORIGINS="http:\/\/127.0.0.1:9780,http:\/\/localhost:9780"/)
  assert.doesNotMatch(rendered, /NASSAV_IMAGE_TAG|NASSAV_DATA_DIR/)
  assert.doesNotMatch(rendered, /not-written/)
})

test('copies native runtime and creates persistent data junctions', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'nassav-runtime-'))
  const source = path.join(root, 'source')
  await mkdir(path.join(source, 'backend', 'app', 'config'), {
    recursive: true,
  })
  await writeFile(path.join(source, 'runtime-manifest.json'), '{"schemaVersion":1}\n')
  await writeFile(
    path.join(source, 'backend', 'app', 'config', 'desktop-config.example.yaml'),
    'BackupPath: null\nBrowserFetch:\n  url: http://127.0.0.1:8192\n'
  )

  const paths = createRuntimePaths(
    path.join(root, 'local'),
    path.join(root, 'resources'),
    '0.2.0',
    false
  )
  paths.runtimeSource = source
  const config = await makeDesktopConfig({
    videoDir: path.join(root, 'videos'),
    password: 'long-enough',
  })
  await prepareRuntime(paths, config, '0.2.0')

  const persistedConfig = await readFile(path.join(paths.dataDir, 'config', 'config.yaml'), 'utf8')
  assert.match(persistedConfig, /BackupPath: ".*backup_sync"/)
  assert.equal(
    await readFile(path.join(paths.runtimeDir, 'backend', 'app', 'config', 'config.yaml'), 'utf8'),
    persistedConfig
  )
  const env = await readFile(paths.envFile, 'utf8')
  assert.match(env, /REDIS_URL="redis:\/\/127.0.0.1:6379\/0"/)

  await writeFile(paths.envFile, `${env}NASSAV_XVIDEO_DIR="E:/xvideos"\n`, 'utf8')
  await prepareRuntime(paths, config, '0.2.0')
  const rewritten = await readFile(paths.envFile, 'utf8')
  assert.match(rewritten, /NASSAV_XVIDEO_DIR="E:\/xvideos"/)
})

test('resolves external dataRoot for import and validates database file', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'nassav-import-'))
  const dataRoot = path.join(root, 'deploy-data')
  await mkdir(path.join(dataRoot, 'db'), { recursive: true })
  await writeFile(path.join(dataRoot, 'db', 'db.sqlite3'), 'sqlite\n')

  const paths = createRuntimePaths(path.join(root, 'local'), root, '0.2.0', false)
  const config = await makeDesktopConfig({
    videoDir: path.join(root, 'videos'),
    password: '',
    dataRoot,
  })

  assert.equal(resolveDataDirectory(paths, config), dataRoot)
  await assertExistingDataRoot(dataRoot)

  const rendered = renderEnvironment(config, dataRoot, '0.2.0', 'fixed-secret')
  assert.match(rendered, /DATABASE_PATH=".*deploy-data\/db\/db.sqlite3"/)
})

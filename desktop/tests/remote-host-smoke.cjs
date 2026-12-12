// Real Electron + synthetic loopback services only. Does not start the real library.
const { app, BrowserWindow, safeStorage } = require('electron')
const { mkdtemp, readFile, rm } = require('node:fs/promises')
const { spawn } = require('node:child_process')
const path = require('node:path')
const os = require('node:os')
const { pathToFileURL } = require('node:url')
const assert = require('node:assert/strict')
const { writeFileSync } = require('node:fs')
const { createDesktopRemote, createRemoteHost } = require('../dist/main/remote-integration.js')
writeFileSync(
  path.join(process.cwd(), '.remote-host-smoke-progress.json'),
  JSON.stringify({
    stage: 'loaded',
    processType: process.type || 'node',
    electron: process.versions.electron || null,
    hasApp: Boolean(app),
  })
)

let child, service, directory
let testFailure = null
let finishing = false
app.on('before-quit', (event) => {
  if (!finishing) event.preventDefault()
})
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
async function until(predicate, timeout = 10000) {
  const deadline = Date.now() + timeout
  while (Date.now() < deadline) {
    const value = await predicate()
    if (value) return value
    await wait(100)
  }
  throw new Error('Synthetic smoke test timed out')
}

;(async () => {
  directory = await mkdtemp(path.join(os.tmpdir(), 'nyxia-electron-remote-'))
  app.setPath('userData', path.join(directory, 'electron-user-data'))
  await app.whenReady()
  const root = path.resolve(__dirname, '../..')
  const packaged = await createDesktopRemote(
    path.join(directory, 'packaged-settings'),
    path.join(root, 'vue_frontend/dist'),
    path.join(root, 'vue_frontend/dist')
  )
  assert.equal((await packaged.request('status')).phase, 'stopped')
  await packaged.stop()
  const receipt = path.join(directory, 'fixture.json')
  child = spawn('node', [path.join(root, 'remote-access/tests/browser-fixture.mjs')], {
    cwd: path.join(root, 'remote-access'),
    env: { ...process.env, NYXIA_REMOTE_TEST_RECEIPT: receipt },
    windowsHide: true,
    stdio: ['pipe', 'ignore', 'pipe'],
  })
  child.stderr.on('data', () => {})
  const configuration = await until(async () => {
    try {
      return JSON.parse(await readFile(receipt, 'utf8'))
    } catch {
      return null
    }
  })
  const { DesktopRemoteService } = await import(
    pathToFileURL(path.join(root, 'remote-access/desktop/service.mjs')).href
  )
  const { defaults } = await import(
    pathToFileURL(path.join(root, 'remote-access/desktop/settings.mjs')).href
  )
  assert.equal(safeStorage.isEncryptionAvailable(), true)
  service = new DesktopRemoteService({
    directory: path.join(directory, 'settings'),
    frontend: path.join(root, 'vue_frontend/dist'),
    moduleRoot: path.join(root, 'remote-access'),
    backend: configuration.backend,
    createHost: createRemoteHost,
    cipher: {
      available: () => safeStorage.isEncryptionAvailable(),
      encrypt: (value) => safeStorage.encryptString(value),
      decrypt: (value) => safeStorage.decryptString(value),
    },
    env: {},
  })
  await service.initialize()
  await service.settings.save(
    {
      ...defaults,
      signalingOrigin: configuration.cloudOrigin,
      appOrigin: configuration.appOrigin,
      agentPort: 17888,
    },
    { adminToken: configuration.admin }
  )
  await service.autoStart()
  assert.equal(service.phase, 'stopped')
  await service.request('start')
  assert.equal(service.phase, 'online')
  const host = BrowserWindow.getAllWindows().find((window) =>
    window.webContents.getURL().startsWith('http://127.0.0.1:17888/')
  )
  assert.ok(host)
  const preferences = host.webContents.getLastWebPreferences()
  assert.equal(preferences.sandbox, true)
  assert.equal(preferences.contextIsolation, true)
  assert.notEqual(preferences.nodeIntegration, true)
  assert.equal(host.webContents.getBackgroundThrottling(), false)
  const diagnostics = await service.request('diagnostics')
  assert.deepEqual(diagnostics.peers, [])
  assert.equal(JSON.stringify(service.status()).includes(configuration.admin), false)
  const encrypted = await readFile(path.join(directory, 'settings/agent-state.bin'))
  assert.equal(encrypted.includes(Buffer.from('privateKey')), false)
  host.webContents.forcefullyCrashRenderer()
  await until(() => service.phase === 'error')
  assert.equal(service.restarts, 0)
  await service.request('start')
  assert.equal(service.phase, 'online')
  await service.stop()
  assert.equal(service.phase, 'stopped')
  console.log(
    'PASS: real Electron hidden host, isolated Renderer, actual signaling, OS-encrypted Agent state, crash handling and manual restart'
  )
})()
  .catch((error) => {
    testFailure = error.message
    process.exitCode = 1
    console.error('FAIL: ' + error.message)
  })
  .finally(async () => {
    try {
      await service?.stop()
    } catch {
      /* cleanup */
    }
    if (child && child.exitCode === null) {
      child.stdin.end('quit\n')
      await Promise.race([new Promise((resolve) => child.once('exit', resolve)), wait(5000)])
      if (child.exitCode === null) child.kill()
    }
    for (const window of BrowserWindow?.getAllWindows() || []) window.destroy()
    if (directory?.startsWith(path.join(os.tmpdir(), 'nyxia-electron-remote-'))) {
      try {
        await rm(directory, { recursive: true, force: true })
      } catch {
        /* Electron releases cache files on exit. */
      }
    }
    writeFileSync(
      path.join(process.cwd(), '.remote-host-smoke-result.json'),
      JSON.stringify({
        passed: !testFailure,
        error: testFailure,
        temporaryDirectory: directory ? path.basename(directory) : null,
      })
    )
    finishing = true
    if (app) app.exit(process.exitCode || 0)
  })

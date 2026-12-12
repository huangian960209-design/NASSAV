import assert from 'node:assert/strict'
import { test } from 'node:test'
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import os from 'node:os'
import path from 'node:path'
import { DesktopRemoteService } from '../desktop/service.mjs'
import { defaults } from '../desktop/settings.mjs'
import { testCipher } from './helpers/cipher.mjs'

test('deployment requires a matching preview, rejects changed public files, and records redacted failures', async () => {
  const { service, directory } = await fixture()
  const calls = []
  try {
    service.moduleRoot = fileURLToPath(new URL('..', import.meta.url))
    await mkdir(path.join(directory, 'insights-addon'))
    for (const file of [
      'index.html',
      'sw.js',
      'manifest.webmanifest',
      'insights-addon/remote.html',
    ])
      await writeFile(path.join(directory, file), file)
    const npmCli = path.join(directory, 'fake-npm.cjs')
    await writeFile(npmCli, '')
    service.findTools = () => ({ node: process.execPath, npmCli })
    service.runner = async (_node, _npm, args, options) => {
      calls.push({ args, input: options.input })
      if (args[0] === 'whoami') return { success: true, output: 'synthetic account' }
      throw new Error('synthetic failure ' + service.settings.secrets.adminToken)
    }
    await service.request('deploy', { action: 'account' })
    await assert.rejects(service.request('deploy', { action: 'pages' }), /預覽/)
    const preview = await service.request('preview')
    await writeFile(path.join(service.plan.bundle.directory, 'index.html'), 'changed after preview')
    await assert.rejects(
      service.request('deploy', { action: 'pages', planId: preview.id }),
      /內容已變更/
    )
    assert.equal(calls.length, 1)
    await assert.rejects(
      service.request('deploy', { action: 'admin-secret', planId: preview.id }),
      (error) =>
        /synthetic failure/.test(error.message) &&
        !error.message.includes(service.settings.secrets.adminToken)
    )
    assert.equal(calls[1].args.includes(service.settings.secrets.adminToken), false)
    assert.equal(calls[1].input, service.settings.secrets.adminToken)
    assert.equal(
      JSON.stringify(service.status()).includes(service.settings.secrets.adminToken),
      false
    )
    assert.equal(service.history.at(-1).success, false)
    await service.settings.save({ ...service.settings.public, pagesProject: 'another-project' })
    await assert.rejects(
      service.request('deploy', { action: 'create-pages', planId: preview.id }),
      /預覽/
    )
  } finally {
    await service.stop()
    await rm(directory, { recursive: true, force: true })
  }
})

async function fixture() {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'nyxia-service-'))
  const events = []
  let changed
  const service = new DesktopRemoteService({
    directory,
    frontend: directory,
    moduleRoot: directory,
    cipher: testCipher(),
    env: {},
    agentFactory: async (options) => {
      assert.equal(typeof options.stateCodec.encode, 'function')
      assert.equal(options.allowTurn, false)
      return {
        start: async () => {
          events.push('agent-start')
          return 'http://127.0.0.1:9785/#host=test-control-only'
        },
        stop: async () => {
          events.push('agent-stop')
        },
        authority: { state: () => ({ devices: [], pending: [] }) },
      }
    },
    createHost: async (url, callback) => {
      assert.equal(url.includes('test-admin-token'), false)
      changed = callback
      events.push('host-start')
      return { destroy: () => events.push('host-stop'), call: async () => ({ peers: [] }) }
    },
  })
  await service.initialize()
  await service.settings.save(
    { ...defaults, signalingOrigin: 'https://signal.test', appOrigin: 'https://app.test' },
    { adminToken: 'test-admin-token-value-for-fixture-only' }
  )
  return { service, directory, events, fault: () => changed('error') }
}

test('saving configuration does not start access; lifecycle and tray options are honored', async () => {
  const { service, directory, events } = await fixture()
  try {
    await service.autoStart()
    assert.deepEqual(events, [])
    await service.request('start')
    assert.equal(service.status().phase, 'online')
    await assert.rejects(service.request('save', { settings: service.settings.public }), /停止/)
    assert.deepEqual(await service.request('diagnostics'), { peers: [] })
    await service.hidden()
    assert.equal(service.status().phase, 'stopped')
    assert.ok(events.indexOf('host-stop') < events.indexOf('agent-stop'))
    await service.settings.save({ ...service.settings.public, autoStart: true, keepInTray: true })
    await service.autoStart()
    await service.hidden()
    assert.equal(service.status().phase, 'online')
    await service.suspend()
    await service.resume()
    assert.equal(service.status().phase, 'suspended')
    assert.equal(service.agent, null)
  } finally {
    await service.stop()
    await rm(directory, { recursive: true, force: true })
  }
})

test('a Renderer fault never auto-restarts by default and emits a real timestamped error', async () => {
  const { service, directory, events, fault } = await fixture()
  try {
    await service.start()
    fault()
    await new Promise((resolve) => setImmediate(resolve))
    assert.equal(service.phase, 'error')
    assert.equal(service.status().lastError.at > 0, true)
    assert.equal(service.recovery, null)
    assert.equal(events.filter((item) => item === 'agent-start').length, 1)
    assert.equal(service.host, null)
  } finally {
    await service.stop()
    await rm(directory, { recursive: true, force: true })
  }
})

test('stopping during Agent initialization prevents a late background host from being created', async () => {
  const { service, directory, events } = await fixture()
  let release
  const factory = service.agentFactory
  service.agentFactory = async (options) => {
    await new Promise((resolve) => {
      release = resolve
    })
    return factory(options)
  }
  try {
    const starting = service.start()
    await new Promise((resolve) => setImmediate(resolve))
    await service.stop()
    release()
    await starting
    assert.equal(events.includes('host-start'), false)
    assert.equal(events.includes('agent-start'), false)
    assert.equal(service.phase, 'stopped')
  } finally {
    await service.stop()
    await rm(directory, { recursive: true, force: true })
  }
})

test('explicit recovery preference retries within its bound and manual stop cancels pending recovery', async () => {
  const { service, directory, events, fault } = await fixture()
  let scheduled
  service.schedule = (callback) => {
    scheduled = callback
    return 1
  }
  service.cancel = () => {
    scheduled = null
  }
  try {
    await service.settings.save({ ...service.settings.public, restartOnFailure: true })
    await service.start()
    fault()
    await new Promise((resolve) => setImmediate(resolve))
    assert.equal(service.restarts, 1)
    scheduled()
    await new Promise((resolve) => setImmediate(resolve))
    assert.equal(service.phase, 'online')
    assert.equal(events.filter((item) => item === 'agent-start').length, 2)
    fault()
    await new Promise((resolve) => setImmediate(resolve))
    assert.equal(typeof scheduled, 'function')
    await service.stop()
    assert.equal(scheduled, null)
  } finally {
    await service.stop()
    await rm(directory, { recursive: true, force: true })
  }
})

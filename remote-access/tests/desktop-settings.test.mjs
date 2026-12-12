import assert from 'node:assert/strict'
import { test } from 'node:test'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import path from 'node:path'
import os from 'node:os'
import { testCipher } from './helpers/cipher.mjs'
import { RemoteSettings, defaults, validateSettings } from '../desktop/settings.mjs'

test('desktop settings default off, encrypt secrets and never return stored values to the renderer', async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'nyxia-remote-settings-'))
  try {
    const cipher = testCipher()
    const store = new RemoteSettings(directory, cipher, {})
    await store.load()
    assert.equal(store.read().autoStart, false)
    assert.equal(store.read().keepInTray, false)
    assert.equal(store.read().restartOnFailure, false)
    assert.equal(store.read().turnEnabled, false)
    const result = await store.generate()
    assert.equal(result.hasAdminToken, true)
    assert.equal(result.adminToken, undefined)
    const token = store.secrets.adminToken
    const file = await readFile(path.join(directory, 'desktop-remote.json'), 'utf8')
    assert.equal(file.includes(token), false)
    const reloaded = new RemoteSettings(directory, cipher, {})
    await reloaded.load()
    assert.equal(reloaded.secrets.adminToken, token)
    await reloaded.save(reloaded.public, { adminToken: '' })
    assert.equal(reloaded.secrets.adminToken, token)
    await assert.rejects(
      new RemoteSettings(directory, { ...cipher, available: () => false }, {}).load()
    )
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
})

test('legacy environment aliases remain supported without silently enabling remote access', async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'nyxia-remote-alias-'))
  try {
    const store = new RemoteSettings(directory, testCipher(), {
      NASSAV_SIGNALING_ORIGIN: 'https://signal.test',
      NASSAV_REMOTE_APP_ORIGIN: 'https://app.test',
      NASSAV_SIGNALING_ADMIN_TOKEN: 'legacy-test-only-token',
    })
    await store.load()
    assert.equal(store.read().signalingOrigin, 'https://signal.test')
    assert.equal(store.read().autoStart, false)
    assert.equal(store.secrets.adminToken, 'legacy-test-only-token')
    for (const origin of [
      'http://example.test',
      'https://example.test/private',
      'https://name:password@example.test',
      'https://example.test/?token=secret',
    ])
      assert.throws(() => validateSettings({ ...defaults, signalingOrigin: origin }))
    assert.throws(() => validateSettings({ ...defaults, pagesProject: 'project & echo secret' }))
    assert.throws(() => validateSettings({ ...defaults, autoStart: 'true' }))
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
})

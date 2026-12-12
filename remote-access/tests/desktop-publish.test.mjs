import assert from 'node:assert/strict'
import { test } from 'node:test'
import { mkdtemp, mkdir, readFile, rm, writeFile, symlink } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import {
  preparePublicBundle,
  verifyPublicBundle,
  deploymentArguments,
  redactOutput,
} from '../desktop/publish.mjs'
import { syncRemoteFrontend } from '../desktop/frontend-sync.mjs'

async function fixture(directory) {
  const source = path.join(directory, 'frontend')
  await mkdir(path.join(source, 'insights-addon'), { recursive: true })
  await mkdir(path.join(source, 'assets'), { recursive: true })
  for (const name of [
    'index.html',
    'sw.js',
    'manifest.webmanifest',
    'insights-addon/remote.html',
    'insights-addon/remote-settings.html',
    'assets/app.js',
  ])
    await writeFile(path.join(source, name), name)
  return source
}

test('deployment whitelist excludes private files and detects changes after preview', async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'nyxia-publish-'))
  try {
    const source = await fixture(directory)
    await writeFile(path.join(source, '.env'), 'private-token')
    await writeFile(path.join(source, 'db.sqlite3'), 'private-database')
    await mkdir(path.join(source, 'media'))
    await writeFile(path.join(source, 'media/private.mp4'), 'private-media')
    const plan = await preparePublicBundle(source, path.join(directory, 'stage'))
    assert.ok(plan.excluded.includes('.env'))
    assert.ok(plan.excluded.includes('media/'))
    await verifyPublicBundle(plan)
    await writeFile(path.join(plan.directory, '.env'), 'injected')
    await assert.rejects(verifyPublicBundle(plan), /未授權/)
    await rm(path.join(plan.directory, '.env'))
    await writeFile(path.join(plan.directory, 'assets/app.js'), 'changed-after-preview')
    await assert.rejects(verifyPublicBundle(plan), /內容已變更/)
    await writeFile(path.join(source, 'assets/app.js'), 'accidental-test-admin-token-value')
    await assert.rejects(
      preparePublicBundle(source, path.join(directory, 'stage'), {
        adminToken: 'accidental-test-admin-token-value',
      }),
      /管理密鑰/
    )
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
})

test('symlink resources are rejected and runtime frontend upgrade preserves old assets and rollback entry', async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'nyxia-frontend-sync-'))
  try {
    const source = await fixture(directory),
      target = path.join(directory, 'runtime')
    await mkdir(target)
    await writeFile(path.join(target, 'index.html'), 'previous-entry')
    await writeFile(path.join(target, 'old.js'), 'old-player-resource')
    assert.equal(await syncRemoteFrontend(source, target, path.join(directory, 'staging')), true)
    assert.equal(
      await readFile(path.join(target, 'remote-settings-base-index.html'), 'utf8'),
      'previous-entry'
    )
    assert.equal(await readFile(path.join(target, 'old.js'), 'utf8'), 'old-player-resource')
    assert.equal(await syncRemoteFrontend(source, target, path.join(directory, 'staging')), false)
    await writeFile(path.join(source, 'assets/app.js'), 'updated')
    await rm(path.join(target, 'sw.js'))
    await writeFile(path.join(target, 'index.html'), 'stale')
    assert.equal(await syncRemoteFrontend(source, target), true)
    for (const name of ['assets/app.js', 'sw.js', 'index.html'])
      assert.deepEqual(await readFile(path.join(target, name)), await readFile(path.join(source, name)))
    assert.equal(await syncRemoteFrontend(source, target), false)
    const external = path.join(directory, 'external')
    await mkdir(external)
    await symlink(
      external,
      path.join(source, 'pwa'),
      process.platform === 'win32' ? 'junction' : 'dir'
    )
    await assert.rejects(preparePublicBundle(source, path.join(directory, 'staging')), /連結/)
    await rm(path.join(source, 'pwa'))
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
})

test('deployment commands are a closed whitelist and secrets/OAuth query strings are redacted', () => {
  const settings = { workerName: 'nyxia-remote', pagesProject: 'nyxia-library' }
  assert.deepEqual(deploymentArguments('pages', settings, 'config.json', 'public'), [
    'pages',
    'deploy',
    'public',
    '--project-name',
    'nyxia-library',
    '--branch',
    'main',
  ])
  assert.throws(() => deploymentArguments('shell', settings, '', ''))
  const result = redactOutput(
    'token=test-secret-value https://dash.cloudflare.com/oauth?code=private-code',
    { adminToken: 'test-secret-value' }
  )
  assert.equal(result.includes('test-secret-value'), false)
  assert.equal(result.includes('private-code'), false)
})

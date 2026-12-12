// Run after building Chrome: yarn node utils/check-local-directory.mjs
// Uses an isolated Chromium profile and OPFS as a test directory; no user files.
import { chromium, expect } from '@playwright/test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { mkdtemp, rm } from 'node:fs/promises'
import https from 'node:https'
import { tmpdir } from 'node:os'
import path from 'node:path'

const profile = await mkdtemp(path.join(tmpdir(), 'nassav-directory-test-'))
assert.equal(path.dirname(profile), path.resolve(tmpdir()))
assert.ok(path.basename(profile).startsWith('nassav-directory-test-'))
let context
let server
try {
  const key = path.join(profile, 'test.key')
  const cert = path.join(profile, 'test.crt')
  const openssl =
    process.platform === 'win32'
      ? 'C:/Program Files/Git/usr/bin/openssl.exe'
      : 'openssl'
  execFileSync(
    openssl,
    [
      'req',
      '-x509',
      '-newkey',
      'rsa:2048',
      '-nodes',
      '-keyout',
      key,
      '-out',
      cert,
      '-subj',
      '/CN=pbs.twimg.com',
      '-days',
      '1',
    ],
    { stdio: 'ignore' }
  )
  server = https.createServer(
    { key: readFileSync(key), cert: readFileSync(cert) },
    (_request, response) => {
      response.writeHead(200, {
        'Content-Type': 'image/jpeg',
        'Access-Control-Allow-Origin': '*',
      })
      response.end(Buffer.from([1, 2, 3, 4]))
    }
  )
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  const port = server.address().port
  const extension = path.resolve('build/chrome')
  const monitoringErrors = []
  context = await chromium.launchPersistentContext(profile, {
    channel: 'chromium',
    headless: true,
    ignoreDefaultArgs: ['--disable-extensions'],
    args: [
      '--ignore-certificate-errors',
      '--no-proxy-server',
      `--host-resolver-rules=MAP pbs.twimg.com:443 127.0.0.1:${port}`,
      '--enable-unsafe-extension-debugging',
      `--disable-extensions-except=${extension}`,
      `--load-extension=${extension}`,
    ],
  })
  console.log('Chromium started')
  context.on('console', message => {
    if (/Sentry Logger.*error|Transport disabled/.test(message.text()))
      monitoringErrors.push(message.text())
  })
  const worker =
    context.serviceWorkers()[0] ??
    (await context
      .waitForEvent('serviceworker', { timeout: 10000 })
      .catch(async error => {
        const diagnostic = await context.newPage()
        await diagnostic.goto('chrome://extensions')
        console.log(
          await diagnostic.evaluate(() => {
            function text(root) {
              return Array.from(root.children)
                .map(el =>
                  el.shadowRoot
                    ? text(el.shadowRoot)
                    : (el.textContent || '') + text(el)
                )
                .join('\n')
            }
            return text(document.body)
          })
        )
        throw error
      }))
  console.log('Extension worker ready')
  const id = worker.url().split('/')[2]
  const manifest = await worker.evaluate(() => chrome.runtime.getManifest())
  assert.ok(
    manifest.version_name.includes('NASSAV local'),
    'Smoke test must use the standalone package'
  )
  const page = await context.newPage()
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  await page.goto(`chrome-extension://${id}/directory-download.html#0`)
  console.log('Transfer page ready')
  assert.equal(
    await page.evaluate(() => typeof window.showDirectoryPicker),
    'function'
  )
  await page.evaluate(async () => {
    // Simulate only the OS picker, preserving real directory handles, IndexedDB,
    // extension messages, host permissions, CSP, fetch and streamed writes.
    window.showDirectoryPicker = () => navigator.storage.getDirectory()
    const directory = await navigator.storage.getDirectory()
    const thumbnails = await directory.getDirectoryHandle('covers', {
      create: true,
    })
    const request = indexedDB.open('nassav-directory', 1)
    const db = await new Promise((resolve, reject) => {
      request.onsuccess = () => resolve(request.result)
      request.onerror = () => reject(request.error)
    })
    await new Promise((resolve, reject) => {
      const tx = db.transaction(['jobs', 'settings'], 'readwrite')
      tx.objectStore('settings').put(directory, 'directory')
      tx.objectStore('settings').put(thumbnails, 'thumbnailDirectory')
      tx.objectStore('jobs').put({
        id: -12347,
        url: 'https://video.twimg.com/nassav-test.mp4',
        filename: 'test.html',
        document:
          '<!doctype html><meta charset="utf-8"><p>創作者與完整內容</p>',
        destination: 'thumbnail',
        fileSize: 0,
        state: 'queued',
      })
      tx.objectStore('jobs').put({
        id: -12346,
        url: 'https://pbs.twimg.com/nassav-cover.jpg',
        filename: 'cover.jpg',
        fileSize: 0,
        state: 'queued',
        destination: 'thumbnail',
      })
      tx.objectStore('jobs').put({
        id: -12345,
        url: 'https://pbs.twimg.com/nassav-test.jpg',
        filename: 'test.jpg',
        fileSize: 0,
        state: 'queued',
      })
      tx.oncomplete = resolve
      tx.onerror = () => reject(tx.error)
    })
    db.close()
  })
  const pagesBefore = context.pages().length
  console.log('Test directory and jobs ready')
  assert.equal(
    await page.evaluate(
      async () =>
        (
          await chrome.runtime.sendMessage({
            action: 'nassav:directory:enqueue',
            id: -12347,
          })
        ).ok
    ),
    true
  )
  assert.equal(
    await page.evaluate(
      async () =>
        (
          await chrome.runtime.sendMessage({
            action: 'nassav:directory:enqueue',
            id: -12346,
          })
        ).ok
    ),
    true
  )
  assert.equal(
    await page.evaluate(
      async () =>
        (
          await chrome.runtime.sendMessage({
            action: 'nassav:directory:enqueue',
            id: -12345,
          })
        ).ok
    ),
    true
  )
  await expect
    .poll(
      () =>
        page.evaluate(async () => {
          const request = indexedDB.open('nassav-directory', 1)
          const db = await new Promise(resolve => {
            request.onsuccess = () => resolve(request.result)
          })
          const done = await new Promise(resolve => {
            const read = db.transaction('jobs').objectStore('jobs').get(-12345)
            read.onsuccess = () => resolve(read.result)
          })
          db.close()
          return done
        }),
      { timeout: 15000 }
    )
    .toMatchObject({ state: 'complete' })
  await expect
    .poll(
      () =>
        page.evaluate(async () => {
          const request = indexedDB.open('nassav-directory', 1)
          const db = await new Promise(resolve => {
            request.onsuccess = () => resolve(request.result)
          })
          const state = await new Promise(resolve => {
            const read = db.transaction('jobs').objectStore('jobs').get(-12346)
            read.onsuccess = () => resolve(read.result?.state)
          })
          db.close()
          return state
        }),
      { timeout: 15000 }
    )
    .toBe('complete')
  assert.equal(context.pages().length, pagesBefore)
  const bytes = await page.evaluate(async () => {
    const request = indexedDB.open('nassav-directory', 1)
    const db = await new Promise(resolve => {
      request.onsuccess = () => resolve(request.result)
    })
    const directory = await new Promise(resolve => {
      const read = db
        .transaction('settings')
        .objectStore('settings')
        .get('directory')
      read.onsuccess = () => resolve(read.result)
    })
    db.close()
    const file = await (await directory.getFileHandle('test.jpg')).getFile()
    return Array.from(new Uint8Array(await file.arrayBuffer()))
  })
  assert.deepEqual(bytes, [1, 2, 3, 4])
  const cover = await page.evaluate(async () => {
    const directory = await navigator.storage.getDirectory()
    const covers = await directory.getDirectoryHandle('covers')
    const file = await (await covers.getFileHandle('cover.jpg')).getFile()
    let wronglySavedToRoot = false
    try {
      await directory.getFileHandle('cover.jpg')
      wronglySavedToRoot = true
    } catch {
      /* expected */
    }
    return {
      bytes: Array.from(new Uint8Array(await file.arrayBuffer())),
      wronglySavedToRoot,
    }
  })
  assert.deepEqual(cover, { bytes: [1, 2, 3, 4], wronglySavedToRoot: false })
  await expect
    .poll(
      () =>
        page.evaluate(async () => {
          const directory = await navigator.storage.getDirectory()
          const covers = await directory.getDirectoryHandle('covers')
          try {
            return await (
              await (await covers.getFileHandle('test.html')).getFile()
            ).text()
          } catch {
            return ''
          }
        }),
      { timeout: 15000 }
    )
    .toBe('<!doctype html><meta charset="utf-8"><p>創作者與完整內容</p>')
  assert.deepEqual(errors, [])
  await page.goto(`chrome-extension://${id}/index.html`)
  const directoryHeading = page.getByText('本機下載資料夾', { exact: true })
  await directoryHeading.waitFor()
  const directoryBox = await directoryHeading.boundingBox()
  const filenameBox = await page
    .getByTestId('filenamePattern-feature-switch')
    .locator('p')
    .first()
    .boundingBox()
  assert.ok(
    directoryBox && filenameBox && Math.abs(directoryBox.x - filenameBox.x) < 1,
    'Settings section headings must align'
  )
  assert.deepEqual(
    monitoringErrors,
    [],
    'Standalone builds must not start an unconfigured Sentry transport'
  )
  console.log(
    'PASS: Background worker saved the file to the selected directory without opening any tabs.'
  )
} finally {
  await context?.close()
  if (server) await new Promise(resolve => server.close(resolve))
  await rm(profile, { recursive: true, force: true })
}

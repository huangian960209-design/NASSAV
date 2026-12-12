// Default dev/build/preview use the preserved sidebar application, never src/App.vue.
import { build, createServer, preview } from 'vite'
import { cp, readFile, readdir, mkdir, rename, writeFile } from 'node:fs/promises'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import path from 'node:path'
import {
  assertCompleteFrontend,
  assertCurrentFrontend,
} from '../../desktop/scripts/frontend-replacement-guard.mjs'
import { pwaPlugin } from '../pwa/plugin.js'

const frontend = fileURLToPath(new URL('../', import.meta.url))
const root = path.resolve(frontend, '..')
const baseline = path.join(root, 'desktop/build/native-runtime/frontend/dist')
const output = path.join(frontend, 'dist')
const configFile = path.join(frontend, 'vite.config.js')
const command = process.argv[2]
if (!['build', 'dev', 'preview'].includes(command))
  throw new Error('Expected build, dev or preview')

async function buildCurrent() {
  await assertCurrentFrontend(baseline)
  await build({ configFile: path.join(frontend, 'vite.insights.config.js') })
  execFileSync(
    process.execPath,
    [
      path.join(root, 'desktop/scripts/install-insights-addon.mjs'),
      '--target',
      baseline,
      '--apply',
    ],
    { cwd: root, stdio: 'inherit' }
  )
  await assertCurrentFrontend(baseline)
  // Capture the entry before copying its versioned assets: another build can
  // publish a new baseline index while the copy is in progress.
  const baselineIndex = await readFile(path.join(baseline, 'index.html'))
  await mkdir(output, { recursive: true })
  // Keep old asset URLs available for existing clients; change the public entry last.
  await cp(baseline, output, {
    recursive: true,
    filter: (source) => source !== path.join(baseline, 'index.html'),
  })
  // Update the old worker naturally, retaining its no-forced-reload playback protection.
  for (const file of [
    'manifest.webmanifest',
    'brand-mark.png',
    'favicon.ico',
    'favicon.svg',
    'favicon-dark.svg',
    'logo.svg',
    'logo-dark.svg',
    'pwa/icon-192.png',
    'pwa/icon-512.png',
    'pwa/maskable-512.png',
    'pwa/apple-touch-icon.png',
  ]) {
    await mkdir(path.dirname(path.join(output, file)), { recursive: true })
    await cp(path.join(frontend, 'public', file), path.join(output, file))
  }
  const temporary = path.join(output, '.current-index.tmp')
  await writeFile(temporary, baselineIndex)
  await rename(temporary, path.join(output, 'index.html'))
  const bundle = { 'index.html': { source: await readFile(path.join(output, 'index.html')) } }
  for (const folder of ['assets', 'insights-addon', 'insights-addon/assets']) {
    for (const file of await readdir(path.join(output, folder))) {
      if (/\.(?:js|css|html)$/.test(file))
        bundle[`${folder}/${file}`] = { source: await readFile(path.join(output, folder, file)) }
    }
  }
  pwaPlugin().generateBundle.call(
    {
      emitFile(asset) {
        bundle[asset.fileName] = asset
      },
    },
    {},
    bundle
  )
  await writeFile(path.join(output, 'sw.js'), bundle['sw.js'].source)
  await assertCompleteFrontend(output)
  console.log('Current sidebar frontend prepared; legacy source entry is not used.')
}

if (command === 'build' || command === 'dev') await buildCurrent()
if (command === 'dev') {
  const server = await createServer({ configFile })
  await server.listen()
  server.printUrls()
}
if (command === 'preview') {
  await assertCurrentFrontend(output)
  const server = await preview({ configFile })
  server.printUrls()
}

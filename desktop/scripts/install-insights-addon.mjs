// Usage: node desktop/scripts/install-insights-addon.mjs [--apply] [--target ABSOLUTE_DIST]
// Default: preview the build/native-runtime and release/win-unpacked targets.
// Writes additive, versioned assets and a reversible index; never deletes the existing UI.
import { cp, mkdir, readFile, readdir, writeFile } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import path from 'node:path'
import {
  discoverDependencies,
  patchEntry,
  patchNavigationRefresh,
  patchSettingsNavigation,
  patchExtensionDownloadPanel,
} from './insights-bundle-adapter.mjs'
import { patchHomeFeed } from './home-feed-adapter.mjs'
import { patchStoragePanel } from './storage-locations-adapter.mjs'
import { patchRemoteSettings } from './remote-settings-adapter.mjs'
import { buildXVideoDetail } from './x-video-detail-adapter.mjs'
import { buildPhotoBridge, patchPhotoEntry } from './photo-library-adapter.mjs'
import { patchPlayerError } from './player-error-adapter.mjs'
import { patchBrandText } from './brand-text-adapter.mjs'
import { patchAccountSettings, patchAuthSetup } from './auth-setup-adapter.mjs'
import { patchSettingsLayout } from './settings-layout-adapter.mjs'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const packages = path.join(root, 'vue_frontend/node_modules/.pnpm')
const parserPackage = (await readdir(packages)).find((name) => name.startsWith('@babel+parser@'))
if (!parserPackage) throw new Error('Vue build parser is missing')
const require = createRequire(import.meta.url)
const { parse } = require(path.join(packages, parserPackage, 'node_modules/@babel/parser'))
const compilerPackage = (await readdir(packages)).find((name) =>
  name.startsWith('@vue+compiler-sfc@')
)
if (!compilerPackage) throw new Error('Vue SFC compiler is missing')
const compiler = require(path.join(packages, compilerPackage, 'node_modules/@vue/compiler-sfc'))
const xDetailSource = await readFile(
  path.join(root, 'vue_frontend/src/views/XVideoDetailView.vue'),
  'utf8'
)
const photoSearchSource = await readFile(
  path.join(root, 'vue_frontend/src/components/ResourceSearchBar.vue'),
  'utf8'
)
const addon = path.join(root, 'vue_frontend/insights-dist')
const manifest = JSON.parse(await readFile(path.join(addon, '.vite/manifest.json'), 'utf8'))
const host = Object.values(manifest).find((entry) => entry.isEntry && entry.name === 'host')
const home = Object.values(manifest).find((entry) => entry.isEntry && entry.name === 'home')
const photos = Object.values(manifest).find((entry) => entry.isEntry && entry.name === 'photos')
const authSetup = Object.values(manifest).find(
  (entry) => entry.isEntry && entry.name === 'authSetup'
)
const settingsLayout = Object.values(manifest).find(
  (entry) => entry.isEntry && entry.name === 'settingsLayout'
)
const settingsStyle = Object.values(manifest).find(
  (entry) => entry.isEntry && entry.name === 'settingsStyle'
)
if (!host) throw new Error('Build the insights add-on first')
if (!home) throw new Error('Build the homepage feed entry first')
if (!photos) throw new Error('Build the photo library entry first')
if (!authSetup) throw new Error('Build the auth setup entry first')
if (!settingsLayout) throw new Error('Build the settings layout entry first')
if (!settingsStyle) throw new Error('Build the settings stylesheet first')
const version = createHash('sha256')
  .update(await readFile(fileURLToPath(import.meta.url)))
  .update(JSON.stringify(manifest))
  .update(await readFile(new URL('./insights-bundle-adapter.mjs', import.meta.url)))
  .update(await readFile(new URL('./home-feed-adapter.mjs', import.meta.url)))
  .update(await readFile(new URL('./remote-settings-adapter.mjs', import.meta.url)))
  .update(await readFile(new URL('./storage-locations-adapter.mjs', import.meta.url)))
  .update(await readFile(new URL('./x-video-detail-adapter.mjs', import.meta.url)))
  .update(xDetailSource)
  .update(photoSearchSource)
  .update(await readFile(new URL('./photo-library-adapter.mjs', import.meta.url)))
  .update(await readFile(new URL('./player-error-adapter.mjs', import.meta.url)))
  .update(await readFile(new URL('./brand-text-adapter.mjs', import.meta.url)))
  .update(await readFile(new URL('./auth-setup-adapter.mjs', import.meta.url)))
  .update(await readFile(new URL('./settings-layout-adapter.mjs', import.meta.url)))
  .update(await readFile(path.join(root, 'vue_frontend/insights-addon/settings-ui.js')))
  .update(await readFile(path.join(root, 'vue_frontend/src/styles/auth-profiles.css')))
  .update(await readFile(path.join(root, 'vue_frontend/src/styles/settings-layout.css')))
  .update(await readFile(path.join(root, 'vue_frontend/src/styles/storage-locations.css')))
  .update(await readFile(path.join(root, 'vue_frontend/src/styles/extension-download.css')))
  .update(await readFile(path.join(root, 'vue_frontend/src/styles/remote-settings.css')))
  .update(await readFile(path.join(root, 'vue_frontend/src/lib/media-error.js')))
  .digest('hex')
  .slice(0, 12)
const targetArg = process.argv.indexOf('--target')
if (
  targetArg >= 0 &&
  (!process.argv[targetArg + 1] || !path.isAbsolute(process.argv[targetArg + 1]))
)
  throw new Error('--target requires an absolute frontend dist directory')
const targets =
  targetArg >= 0
    ? [path.resolve(process.argv[targetArg + 1])]
    : [
        path.join(root, 'desktop/build/native-runtime/frontend/dist'),
        path.join(root, 'desktop/release/win-unpacked/resources/runtime/frontend/dist'),
      ]
const apply = process.argv.includes('--apply')
for (const target of targets) {
  const baseIndex = path.join(target, 'insights-base-index.html')
  let html
  try {
    html = await readFile(baseIndex, 'utf8')
  } catch (error) {
    if (error.code !== 'ENOENT') throw error
    html = await readFile(path.join(target, 'index.html'), 'utf8')
  }
  const entry = html.match(/src="\/assets\/([^"?]+\.js)"/)?.[1]
  if (!entry) throw new Error(`Cannot identify original entry: ${target}`)
  const assets = path.join(target, 'assets')
  const available = new Set(await readdir(assets))
  const graph = new Map()
  const pending = [entry]
  while (pending.length) {
    const name = pending.pop()
    if (graph.has(name)) continue
    const code = await readFile(path.join(assets, name), 'utf8')
    graph.set(name, code)
    pending.push(
      ...discoverDependencies(code, available).filter((dependency) => !graph.has(dependency))
    )
  }
  // Rebuild only X detail; retain the shell, shared Vue, API and action components.
  if ([...graph.keys()].filter((name) => name.startsWith('XVideoDetailView-')).length !== 1)
    throw new Error('Cannot uniquely identify preserved X detail')
  for (const [name, code] of graph) {
    if (name.startsWith('XVideoDetailView-'))
      graph.set(
        name,
        buildXVideoDetail(xDetailSource, {
          compiler,
          parse,
          original: code,
          entryCode: graph.get(entry),
        })
      )
  }
  const storageEntry = Object.values(manifest).find(
    (entry) => entry.isEntry && entry.name === 'storageLocations'
  )
  if (!storageEntry) throw new Error('Storage locations entry missing')
  const homeModules = [...graph.keys()].filter((name) => name.startsWith('HomeView-'))
  const resourceModules = [...graph.keys()].filter((name) => name.startsWith('ResourceDetailView-'))
  if (resourceModules.length !== 1)
    throw new Error('Cannot uniquely identify resource playback page')
  graph.set(resourceModules[0], patchPlayerError(graph.get(resourceModules[0]), { parse }))
  const settingsModules = [...graph.keys()].filter((name) => name.startsWith('SettingsView-'))
  if (settingsModules.length !== 1) throw new Error('Cannot uniquely identify settings navigation')
  graph.set(
    settingsModules[0],
    patchExtensionDownloadPanel(patchSettingsNavigation(graph.get(settingsModules[0]), { parse }), {
      parse,
    })
  )
  graph.set(
    settingsModules[0],
    patchAccountSettings(
      patchSettingsLayout(
        patchRemoteSettings(graph.get(settingsModules[0]), {
          parse,
          pageUrl:
            '/insights-addon/remote-settings.html?v=' +
            encodeURIComponent(
              Object.values(manifest).find((item) => item.isEntry && item.name === 'remoteSettings')
                ?.file || ''
            ),
        }),
        { parse, moduleUrl: `/insights-addon/${settingsLayout.file}` }
      ),
      { parse, moduleUrl: `/insights-addon/${authSetup.file}` }
    )
  )
  const patchedStorage = patchStoragePanel(graph.get(settingsModules[0]), {
    parse,
    entryCode: graph.get(entry),
    moduleUrl: `/insights-addon/${storageEntry.file}`,
  })
  if (!patchedStorage) throw new Error('Cannot uniquely identify storage panel')
  graph.set(settingsModules[0], patchedStorage)
  const collectionModules = [...graph.keys()].filter((name) =>
    name.startsWith('AddToCollectionMenu-')
  )
  if (homeModules.length !== 1 || collectionModules.length !== 1)
    throw new Error('Cannot uniquely identify preserved homepage dependencies')
  graph.set(
    homeModules[0],
    patchHomeFeed(graph.get(homeModules[0]), {
      parse,
      entryCode: graph.get(entry),
      collectionFile: collectionModules[0],
      homeUrl: `/insights-addon/${home.file}`,
    })
  )
  graph.set(
    entry,
    patchAuthSetup(
      patchNavigationRefresh(
        patchEntry(patchPhotoEntry(graph.get(entry), { parse, bridge: 'PhotoLibrary.js' }), {
          parse,
          hostUrl: `/insights-addon/${host.file}`,
          pageUrl: `/insights-addon/index.html?v=${version}`,
        }),
        { parse }
      ),
      { parse, moduleUrl: `/insights-addon/${authSetup.file}` }
    )
  )
  const paginations = [...graph.keys()].filter((name) => name.startsWith('ResourcePagination-'))
  if (paginations.length !== 1) throw new Error('Cannot uniquely identify photo pagination')
  graph.set(
    'PhotoLibrary.js',
    buildPhotoBridge({
      compiler,
      parse,
      searchSource: photoSearchSource,
      entry,
      entryCode: graph.get(entry),
      pagination: paginations[0],
      photoUrl: `/insights-addon/${photos.file}`,
    })
  )
  const mapping = new Map(
    [...graph.keys()].map((name) => [name, name.replace(/\.js$/, `-insights-${version}.js`)])
  )
  for (const [name, code] of graph) {
    graph.set(name, patchBrandText(code, { parse }))
  }
  function rewrite(text) {
    for (const [before, after] of mapping) text = text.split(before).join(after)
    return text
  }
  const output = new Map([...graph].map(([name, code]) => [mapping.get(name), rewrite(code)]))
  for (const code of output.values()) parse(code, { sourceType: 'module' })
  if (apply) {
    await mkdir(path.join(target, 'insights-addon'), { recursive: true })
    await cp(addon, path.join(target, 'insights-addon'), { recursive: true })
    await writeFile(baseIndex, html)
    for (const [name, code] of output) await writeFile(path.join(assets, name), code)
    await writeFile(
      path.join(target, 'insights-addon-manifest.json'),
      JSON.stringify(
        { version, originalEntry: entry, entry: mapping.get(entry), assets: [...output.keys()] },
        null,
        2
      ) + '\n'
    )
    // Switch the entry last, after every dependency has been prepared successfully.
    const styles = [
      ...new Set([
        ...(home.css || []),
        ...(host.css || []),
        ...(photos.css || []),
        ...(authSetup.css || []),
        ...(settingsStyle.css || []),
      ]),
    ]
      .map((file) => `<link rel="stylesheet" href="/insights-addon/${file}">`)
      .join('\n')
    await writeFile(
      path.join(target, 'index.html'),
      rewrite(html)
        .replace('<title>NASSAV - AV 資源管理</title>', '<title>Nyxia - 私人媒體管理平台</title>')
        .replace('<title>NASSAV - 视频资源管理</title>', '<title>Nyxia - 私人媒體管理平台</title>')
        .replace('</head>', `${styles}\n</head>`)
    )
  }
  console.log(
    `${apply ? 'Installed' : 'Validated'} insights ${version}: ${target} (${output.size} preserved modules)`
  )
}

import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createRequire } from 'node:module'
import { readdirSync } from 'node:fs'
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import path from 'node:path'
import os from 'node:os'
import {
  patchEntry,
  discoverDependencies,
  patchNavigationRefresh,
  patchSettingsNavigation,
  patchExtensionDownloadPanel,
} from '../../desktop/scripts/insights-bundle-adapter.mjs'
import {
  assertFrontendReplacement,
  assertCurrentFrontend,
} from '../../desktop/scripts/frontend-replacement-guard.mjs'
import { targetFromMediaUrl } from '../insights-addon/host.js'

const packages = fileURLToPath(new URL('../node_modules/.pnpm/', import.meta.url))
const parser = readdirSync(packages).find((name) => name.startsWith('@babel+parser@'))
const require = createRequire(import.meta.url)
const { parse } = require(path.join(packages, parser, 'node_modules/@babel/parser'))
const fixture = `function createVNode(){};function progress(e,t,n={}){const Q=unref(e),U=t.value;const payload={increment_watch_count:true};watch(t,()=>{});beforeUnmount(()=>{window.removeEventListener("pagehide",save)});return payload}
api.interceptors.response.use(response=>{return response.data});
const app=createApp(App);app.use(pinia());app.use(router);app.mount("#app");
const preservedFeatures=["sidebar-drag desktop-window-drag","/resources/collections","/x","/playback-wall"];
function taskSocket(){return new WebSocket("/nassav/ws/tasks/")}
createVNode(Link,{to:"/recommendations"});
export{createVNode as s};`

test('packaged adapter preserves the existing shell and labels actual progress players', () => {
  const patched = patchEntry(fixture, {
    parse,
    hostUrl: '/insights-addon/host-hash.js',
    pageUrl: '/insights-addon/index.html',
  })
  parse(patched, { sourceType: 'module' })
  assert.ok(patched.includes('router.addRoute({path:"/insights"'))
  assert.ok(patched.includes('createVNode("iframe"'))
  assert.ok(patched.includes('dataset.nassavInsightsTarget'))
  assert.ok(patched.includes('nassav:insights:api'))
  assert.ok(patched.includes('"/resources/collections","/x","/playback-wall"'))
  assert.ok(patched.includes('app.mount("#app")'))
  assert.ok(patched.includes('await module.initializeRemoteAccess(api);try{module.install('))
  assert.ok(patched.includes('return __nassavTaskSocket("/nassav/ws/tasks/")'))
  assert.ok(patched.includes('__nassavTaskSocket=module.createTaskSocket;'))
})

test('packaged router waits for transport initialization and never mounts after initialization failure', async () => {
  async function boot(fail) {
    const operations = []
    let release
    const gate = new Promise((resolve, reject) => {
      release = () => (fail ? reject(new Error('unavailable')) : resolve())
    })
    const code = patchEntry(fixture, { parse, hostUrl: '/host', pageUrl: '/insights' })
      .replace('import("/host")', 'Promise.resolve(host)')
      .replace('export{createVNode as s};', '')
    const router = { addRoute() {} }
    const app = {
      use(value) {
        if (value === router) operations.push('router')
      },
      mount() {
        operations.push('mount')
      },
    }
    const host = { createTaskSocket() {}, initializeRemoteAccess: () => gate, install() {} }
    const document = {
      querySelector() {
        return {
          set textContent(value) {
            operations.push('error')
          },
        }
      },
    }
    new Function('createApp', 'App', 'pinia', 'router', 'api', 'Link', 'host', 'document', code)(
      () => app,
      {},
      () => ({}),
      router,
      { interceptors: { response: { use() {} } } },
      {},
      host,
      document
    )
    await new Promise((resolve) => setImmediate(resolve))
    assert.deepEqual(operations, [])
    release()
    await new Promise((resolve) => setImmediate(resolve))
    assert.deepEqual(operations, fail ? ['error'] : ['router', 'mount'])
  }
  await boot(false)
  await boot(true)
})

test('unknown packaged bootstraps fail before any deployment', () => {
  assert.throws(
    () => patchEntry(fixture + '\nother.interceptors.response.use(r=>{return r})', { parse }),
    /Cannot uniquely identify packaged API/
  )
  assert.throws(
    () => patchEntry('export const oldApp = true', { parse }),
    /Cannot uniquely identify/
  )
  assert.throws(
    () => patchEntry(fixture.replace('app.mount("#app")', 'app.start()'), { parse }),
    /bootstrap missing/
  )
})

test('module discovery follows local chunk imports without crossing the asset root', () => {
  const files = new Set(['app.js', 'page.js', 'other.js'])
  assert.deepEqual(
    discoverDependencies(
      'import "./app.js";import("assets/page.js");const deps=["other.js","../secret.js","https://example.com/app.js"]',
      files
    ),
    ['app.js', 'page.js', 'other.js']
  )
})

test('only same-origin library streams can be used as playback identities', () => {
  assert.equal(
    targetFromMediaUrl('/nassav/api/downloads/ABC-123/stream?start=5', 'http://localhost'),
    'ABC-123'
  )
  assert.equal(targetFromMediaUrl('/nassav/api/xvideos/12/stream', 'http://localhost'), 'x:12')
  assert.equal(
    targetFromMediaUrl('https://external.example/nassav/api/xvideos/12/stream', 'http://localhost'),
    ''
  )
  assert.equal(targetFromMediaUrl('blob:http://localhost/example', 'http://localhost'), '')
})

test('ordinary source sync refuses to overwrite the newer sidebar UI', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'nassav-insights-guard-'))
  try {
    for (const name of ['source', 'target']) {
      await mkdir(path.join(root, name, 'assets'), { recursive: true })
      await writeFile(
        path.join(root, name, 'index.html'),
        '<script src="/assets/index.js"></script>'
      )
    }
    await writeFile(path.join(root, 'source/assets/index.js'), 'old top navbar')
    await writeFile(path.join(root, 'target/assets/index.js'), 'sidebar-drag desktop-window-drag')
    await assert.rejects(
      assertFrontendReplacement(path.join(root, 'source'), [path.join(root, 'target')]),
      /Refusing to replace/
    )
    await assert.rejects(assertCurrentFrontend(path.join(root, 'source')), /Refusing to fall back/)
    await assert.rejects(assertCurrentFrontend(path.join(root, 'missing')), /Refusing to fall back/)
    await assert.doesNotReject(assertCurrentFrontend(path.join(root, 'target')))
    await assert.doesNotReject(
      assertFrontendReplacement(path.join(root, 'source'), [path.join(root, 'target')], true)
    )
  } finally {
    assert.ok(
      path.resolve(root).startsWith(path.resolve(os.tmpdir()) + path.sep + 'nassav-insights-guard-')
    )
    await rm(root, { recursive: true, force: true })
  }
})

test('sidebar remeasures its original glass after injected navigation moves links', () => {
  const source = `function mounted(){}function unmounted(){}
  function setup(){const {refresh:refreshGlass}=glass({activeSelector:".nav-item.active"});return refreshGlass}
  export{mounted as m,unmounted as D};`
  const result = patchNavigationRefresh(source, { parse })
  parse(result, { sourceType: 'module' })
  assert.ok(
    result.includes('document.addEventListener("nassav:insights:navigation-changed",refreshGlass)')
  )
  assert.ok(
    result.includes(
      'document.removeEventListener("nassav:insights:navigation-changed",refreshGlass)'
    )
  )
  assert.ok(result.includes('return refreshGlass'))
  assert.throws(
    () => patchNavigationRefresh('export const old = true', { parse }),
    /anchors missing/
  )
})

test('settings icons use an equal width column and the matching extension icon style', () => {
  const source = `const menu={__name:"SettingsSidebarMenu"};
  const extension={id:"extensions",name:"擴充功能",svg:!0};
  const icon={key:1,class:"text-xl leading-none"};
  const row="flex w-full items-center gap-3 rounded-lg px-4 py-3 text-left transition-colors duration-200";`
  const result = patchSettingsNavigation(source, { parse })
  assert.ok(result.includes('icon:"🧩"'))
  assert.ok(result.includes('h-6 w-6 shrink-0 items-center justify-center'))
  assert.ok(result.includes('min-h-12 w-full'))
  assert.throws(() => patchSettingsNavigation(source + source, { parse }), /not unique/)
  assert.throws(() => patchSettingsNavigation('export default {}', { parse }), /anchor missing/)
})

test('extension panel receives scoped readable styling without changing download links', () => {
  const source = `const surface={class:"space-y-6 text-text-primary"};const panel={__name:"ExtensionDownloadPanel"};const url="/extensions/nassav-media-harvest-chrome.zip";`
  const result = patchExtensionDownloadPanel(source, { parse })
  assert.ok(result.includes('class:"extension-download-panel"'))
  assert.ok(result.includes('/extensions/nassav-media-harvest-chrome.zip'))
  assert.throws(() => patchExtensionDownloadPanel('export default {}', { parse }), /anchor missing/)
})
import { patchStoragePanel } from '../../desktop/scripts/storage-locations-adapter.mjs'

test('storage capacity appears above directory forms on every render', () => {
  const code = `import {s} from './index-fixture.js';const panel={__name:'StorageDataPanel',setup(){return ()=>({children:['heading','video','xvideo',{children:[{props:{class:'grid xl:grid-cols-4'},label:'capacity'},'usage','files'],dynamicChildren:['cards','files']}],dynamicChildren:['optimized']})}};`
  const entryCode = `const api={getPaths(){return '/storage/paths'}};export {api as paths};`
  const patched = patchStoragePanel(code, { parse, entryCode, moduleUrl: '/extra.js' })
  const executable = patched.replace(/^import .*?;\s*/gm, '')
  const runtime = { s: (component) => component, z: () => {}, m: () => {}, paths: {}, G: () => {} }
  const panel = new Function(
    '__storageRuntime',
    'createStorageLocations',
    `${executable};return panel`
  )(runtime, () => 'directories')
  const render = panel.setup({}, {})
  for (let i = 0; i < 2; i++) {
    const vnode = render()
    assert.deepEqual(
      vnode.children.map((child) => child.label || (typeof child === 'string' ? child : 'stats')),
      ['heading', 'capacity', 'video', 'xvideo', 'directories', 'stats']
    )
    assert.deepEqual(vnode.children[5].children, ['usage', 'files'])
    assert.equal(vnode.children[5].dynamicChildren, null)
    assert.equal(vnode.dynamicChildren, null)
  }
})

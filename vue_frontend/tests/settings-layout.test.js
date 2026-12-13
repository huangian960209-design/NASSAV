import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createRequire } from 'node:module'
import { readdirSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import path from 'node:path'
import { patchSettingsLayout } from '../../desktop/scripts/settings-layout-adapter.mjs'
import {
  createBookmarkletPanel,
  createGeneralSettingsPanel,
  createSettingsSidebarMenu,
  createStorageDataPanel,
  createTrainingHistory,
  createTrainingSetup,
} from '../insights-addon/settings-layout.js'
import { createStorageLocations } from '../insights-addon/storage-locations.js'

const packages = fileURLToPath(new URL('../node_modules/.pnpm/', import.meta.url))
const parser = readdirSync(packages).find((name) => name.startsWith('@babel+parser@'))
const require = createRequire(import.meta.url)
const { parse } = require(path.join(packages, parser, 'node_modules/@babel/parser'))

function h(type, props, children) {
  return { type, props: props || {}, children: children ?? null }
}

function collectNodes(vnode, predicate, out = []) {
  if (!vnode) return out
  if (Array.isArray(vnode)) {
    for (const child of vnode) collectNodes(child, predicate, out)
    return out
  }
  if (typeof vnode === 'object') {
    if (predicate(vnode)) out.push(vnode)
    if (vnode.children) collectNodes(vnode.children, predicate, out)
  }
  return out
}

const fixture = `import { s as createVNode, a1 as CustomSelect } from "./index-fixture.js";
import { c as buildBookmarkletHref } from "./bookmarklet-fixture.js";
import { R as ResourcePagination } from "./ResourcePagination-fixture.js";
const menuCfg = {class:"flex gap-6"};
const sideCfg = {class:"w-64 flex-shrink-0"};
const mainCfg = {class:"flex-1"};
const SettingsSidebarMenu = { __name: "SettingsSidebarMenu", setup() { return () => null; } };
const GeneralSettingsPanel = { __name: "GeneralSettingsPanel", setup() { return () => null; } };
const DesktopWindowSettingsPanel = { __name: "DesktopWindowSettingsPanel", setup() { return () => null; } };
const TrainingSetup = Ct({ __name: "TrainingSetup", setup() { return () => null; } });
const TrainingHistory = Ct({ __name: "TrainingHistory", setup() { return () => null; } });
const TrainingResult = Ct({ __name: "TrainingResult", setup() { return () => null; } });
const FocusTrainingPanel = Ct({ __name: "FocusTrainingPanel", setup() { return () => null; } });
const BookmarkletPanel = { __name: "BookmarkletPanel", setup() { return () => null; } };
const StorageDataPanel = { __name: "StorageDataPanel", setup() { return () => null; } };
const QrCodeDialog = { __name: "QrCodeDialog", setup() { return () => null; } };
const SettingsView = {
  __name: "SettingsView",
  setup() {
    const active = ref("general");
    const subtitle = "配置系統引擎、Cookie 與儲存資料";
    const card = {class:"tw-surface-overlay rounded-xl p-6"};
    return () => [active, subtitle, card];
  }
};`

test('patchSettingsLayout updates shell classes, frameless general panel, and all component setups', () => {
  const patched = patchSettingsLayout(fixture, {
    parse,
    moduleUrl: '/insights-addon/settings-layout-hash.js',
  })
  parse(patched, { sourceType: 'module' })
  assert.ok(patched.includes('{class:"nyxia-settings-shell"}'))
  assert.ok(patched.includes('{class:"nyxia-settings-sidebar"}'))
  assert.ok(patched.includes('{class:"nyxia-settings-main"}'))
  assert.ok(patched.includes('"管理系統偏好與使用者資料"'))
  assert.ok(
    patched.includes('class:"nyxia-settings-panel-frameless"')
  )
  assert.ok(patched.includes('SettingsSidebarMenu.setup = __createSettingsSidebarMenu'))
  assert.ok(patched.includes('GeneralSettingsPanel.setup = __createGeneralSettingsPanel'))
  assert.ok(patched.includes('DesktopWindowSettingsPanel.setup = __createDesktopWindowPanel'))
  assert.ok(patched.includes('TrainingSetup.setup = __createTrainingSetup'))
  assert.ok(patched.includes('TrainingHistory.setup = __createTrainingHistory'))
  assert.ok(patched.includes('FocusTrainingPanel.setup = __createFocusTrainingPanel'))
  assert.ok(patched.includes('BookmarkletPanel.setup = __createBookmarkletPanel'))
  assert.ok(patched.includes('StorageDataPanel.setup = __createStorageDataPanel'))
})

test('patchSettingsLayout throws when required anchors are missing', () => {
  assert.throws(
    () => patchSettingsLayout('export const empty = true;', { parse, moduleUrl: '/x.js' }),
    /anchors missing/
  )
})

test('createAccountSettingsPanel collapses edit form by default and marks swatches off Liquid Glass', async () => {
  const authSetupPath = fileURLToPath(new URL('../insights-addon/auth-setup.js', import.meta.url))
  const authSetupSource = readFileSync(authSetupPath, 'utf8')
    .replace(/^import\s+['"][^'"]+\.css['"]\s*;?\r?\n/gm, '')
    .replace(/export\s+/g, '')
  const { createAccountSettingsPanel } = new Function(
    `${authSetupSource}; return { createAccountSettingsPanel };`
  )()

  let mountedHook = null
  const ref = (initial) => ({ value: initial })
  const onMounted = (fn) => {
    mountedHook = fn
  }
  const authApi = {
    async getProfiles() {
      return {
        data: {
          current_username: 'hachi',
          profiles: [
            { id: 1, username: 'hachi', avatar_color: 'coral' },
            { id: 2, username: 'guest', avatar_color: 'blue' },
          ],
        },
      }
    },
  }

  const panel = createAccountSettingsPanel({
    h,
    ref,
    onMounted,
    authApi,
    useSessionStore: () => ({ username: 'hachi' }),
    useToast: () => ({ success() {} }),
  })

  const render = panel.setup()
  assert.equal(typeof mountedHook, 'function')
  await mountedHook()

  // Initial state: form is collapsed
  const initialTree = render()
  assert.equal(
    collectNodes(initialTree, (n) => n.type === 'form').length,
    0,
    'Account form should be collapsed on initial load'
  )
  const rows = collectNodes(initialTree, (n) => n.props?.class?.includes?.('nyxia-account-row'))
  assert.equal(rows.length, 2)

  // Click edit on first user -> form expands and swatches have data-liquid-glass="off"
  const editButtons = collectNodes(
    initialTree,
    (n) => n.type === 'button' && n.props?.class === 'nyxia-account-edit-btn'
  )
  editButtons[0].props.onClick()

  const expandedTree = render()
  assert.equal(collectNodes(expandedTree, (n) => n.type === 'form').length, 1)
  const swatches = collectNodes(
    expandedTree,
    (n) => Array.isArray(n.props?.class) && n.props.class.includes('nyxia-color-swatch')
  )
  assert.ok(swatches.length > 0)
  for (const swatch of swatches) {
    assert.equal(swatch.props['data-liquid-glass'], 'off')
  }

  // Click cancel -> form collapses again
  const cancelBtn = collectNodes(
    expandedTree,
    (n) => n.type === 'button' && n.children === '取消'
  )[0]
  cancelBtn.props.onClick()
  assert.equal(collectNodes(render(), (n) => n.type === 'form').length, 0)
})

test('createSettingsSidebarMenu groups items into 3 categories with monochrome SVGs and no emojis', () => {
  const setupSidebar = createSettingsSidebarMenu({ h })
  const sidebarTree = setupSidebar(
    {
      items: [
        { id: 'general', name: '通用設定', icon: '⚙️' },
        { id: 'bookmarklet', name: '書籤小工具', icon: '🔖' },
        { id: 'cookies', name: 'Cookie 管理', icon: '🍪' },
        { id: 'storage', name: '儲存資料', icon: '💾' },
      ],
      activeId: 'general',
    },
    { emit() {} }
  )()
  const groups = collectNodes(sidebarTree, (n) => n.props?.class === 'nyxia-settings-nav-group')
  assert.equal(groups.length, 3)
  const svgs = collectNodes(sidebarTree, (n) => n.type === 'svg')
  assert.equal(svgs.length, 4)
  assert.equal(collectNodes(sidebarTree, (n) => n.children === '⚙️').length, 0)

  const setupGeneral = createGeneralSettingsPanel({ h, CustomSelect: { name: 'CustomSelect' } })
  const generalTree = setupGeneral(
    {
      settings: {
        colorMode: 'dark',
        showActorAvatar: true,
        actorNameLanguage: 'ja',
        displayTitle: 'source_title',
        searchResultDisplayStyle: 'grid',
        reelHighlightSeconds: '300',
      },
      previewFont: 'TheWriteRight',
      displayTitleOptions: [{ value: 'source_title', label: '原站標題' }],
      searchResultDisplayOptions: [{ value: 'grid', label: '標準網格' }],
      reelHighlightOptions: [{ value: '300', label: '5 分鐘' }],
      availableFonts: [{ value: 'TheWriteRight', label: 'TheWriteRight', isDefault: false }],
    },
    { emit() {} }
  )()
  const cards = collectNodes(generalTree, (n) => n.type === 'section')
  assert.equal(cards.length, 3)
  const switches = collectNodes(generalTree, (n) => n.props?.role === 'switch')
  assert.equal(switches.length, 1)
  assert.equal(switches[0].props['data-liquid-glass'], 'off')
})

test('createTrainingSetup renders 4 rectangular choice cards without Liquid Glass and compact TrainingHistory empty state', () => {
  const setupTraining = createTrainingSetup({
    h,
    computed: (fnOrObj) => ({
      get value() {
        return typeof fnOrObj === 'function' ? fnOrObj() : fnOrObj.get()
      },
      set value(v) {
        if (typeof fnOrObj === 'object' && fnOrObj.set) fnOrObj.set(v)
      },
    }),
    perceivedRateRange: (rate, jitter) => ({ min: rate - jitter, max: rate + jitter }),
  })
  const tree = setupTraining(
    {
      settings: {
        mode: 'hidden',
        durationMinutes: 10,
        randomMinimumMinutes: 5,
        randomMaximumMinutes: 20,
        perceivedRate: 0.8,
        randomPerceivedRate: false,
        perceivedRateJitter: 0.1,
        delayedFeedback: true,
        deepFocus: false,
      },
      embedded: true,
    },
    { emit() {} }
  )()
  const choices = collectNodes(
    tree,
    (n) => Array.isArray(n.props?.class) && n.props.class.includes('settings-choice-card')
  )
  assert.equal(choices.length, 4)
  for (const choice of choices) {
    assert.equal(choice.props['data-liquid-glass'], 'off')
  }
  assert.equal(collectNodes(tree, (n) => n.children === 'Training Setup').length, 0)

  const setupHistory = createTrainingHistory({
    h,
    formatDuration: (v) => `${v}s`,
    formatSignedDuration: (v) => `${v}s`,
  })
  const emptyTree = setupHistory({ sessions: [], embedded: true })()
  assert.equal(collectNodes(emptyTree, (n) => n.props?.class === 'nyxia-empty-state').length, 1)
})

test('createBookmarkletPanel renders draggable bookmarklet pill and 3 install steps', () => {
  const setupBookmarklet = createBookmarkletPanel({
    h,
    ref: (initial) => ({ value: initial }),
    computed: (fn) => ({ get value() { return fn() } }),
    buildBookmarkletHref: (origin) => `javascript:void('${origin}')`,
    brandIcon: '/brand.png',
  })
  const tree = setupBookmarklet({ appOrigin: 'http://127.0.0.1:9780' })()
  const anchors = collectNodes(tree, (n) => n.type === 'a' && n.props?.draggable === 'true')
  assert.equal(anchors.length, 1)
  assert.ok(anchors[0].props.href.includes('http://127.0.0.1:9780'))
  const steps = collectNodes(tree, (n) => n.type === 'li')
  assert.equal(steps.length, 3)
})

test('createStorageDataPanel computes capacity dynamically and StorageLocations collapses path inputs by default', async () => {
  let mountedFn = null
  const setupStorage = createStorageDataPanel({
    h,
    ref: (initial) => ({ value: initial }),
    computed: (fn) => ({ get value() { return fn() } }),
    watch: () => {},
    onMounted: (fn) => {
      mountedFn = fn
    },
    storageApi: {
      async getPaths() {
        return { data: { video_dir: 'D:/Video', xvideo_dir: 'D:/X' } }
      },
      async getStats() {
        return {
          data: {
            overview: {
              video_total_gb: 12.5,
              video_file_count: 10,
              xvideo_total_gb: 7.5,
              xvideo_file_count: 5,
              other_total_gb: 1.25,
              categories: [],
            },
            videos: { items: [], total: 0, page: 1, page_size: 50, pages: 1 },
          },
        }
      },
    },
    useToast: () => ({ error() {}, success() {} }),
    useRoute: () => ({ fullPath: '/settings?panel=storage' }),
    RouterLink: { name: 'RouterLink' },
    CustomSelect: { name: 'CustomSelect' },
    ResourcePagination: { name: 'ResourcePagination' },
  })
  const renderStorage = setupStorage()
  await mountedFn()
  const tree = renderStorage()
  assert.equal(tree.children.length, 4)
  assert.equal(
    collectNodes(tree, (n) => n.props?.class === 'nyxia-capacity-total')[0].children,
    '21.25 GB'
  )
  assert.equal(collectNodes(tree, (n) => n.type === 'form').length, 0)

  let locMounted = null
  const loc = createStorageLocations({
    h,
    ref: (initial) => ({ value: initial }),
    onMounted: (fn) => {
      locMounted = fn
    },
    api: {
      async getPaths() {
        return {
          data: {
            directories: [{ key: 'cover', label: '影片封面', path: 'resource/cover' }],
          },
        }
      },
    },
    useToast: () => ({ error() {}, success() {} }),
  })
  const renderLoc = loc.setup()
  await locMounted()
  assert.equal(collectNodes(renderLoc(), (n) => n.type === 'form').length, 0)
  const changeBtn = collectNodes(
    renderLoc(),
    (n) => n.type === 'button' && n.children === '變更'
  )[0]
  changeBtn.props.onClick()
  assert.equal(collectNodes(renderLoc(), (n) => n.type === 'form').length, 1)
})

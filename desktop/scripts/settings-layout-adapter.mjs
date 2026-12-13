// Replace preserved SettingsView layout and panels with the unified macOS-style Settings UI system.
export function patchSettingsLayout(code, { parse, moduleUrl, requireExtended = true }) {
  const marker = '/*nassav-settings-layout-addon*/'
  if (code.includes(marker)) return code

  const ast = parse(code, { sourceType: 'module' })
  const entry = ast.program.body.find(
    (node) => node.type === 'ImportDeclaration' && /\/index-/.test(node.source.value)
  )
  const bookmarkletImport = ast.program.body.find(
    (node) => node.type === 'ImportDeclaration' && /\/bookmarklet-/.test(node.source.value)
  )
  const paginationImport = ast.program.body.find(
    (node) => node.type === 'ImportDeclaration' && /\/ResourcePagination-/.test(node.source.value)
  )

  const hasNameProp = (obj, name) =>
    obj?.type === 'ObjectExpression' &&
    obj.properties.some((p) => p.key?.name === '__name' && p.value?.value === name)

  const componentDecl = (name) =>
    ast.program.body
      .flatMap((node) => node.declarations || [])
      .find(
        (node) =>
          hasNameProp(node.init, name) ||
          (node.init?.type === 'CallExpression' && hasNameProp(node.init.arguments?.[0], name))
      )

  const viewDecl = componentDecl('SettingsView')
  const sidebarDecl = componentDecl('SettingsSidebarMenu')
  const generalDecl = componentDecl('GeneralSettingsPanel')
  if (!entry || !viewDecl || !sidebarDecl || !generalDecl) {
    throw new Error('Settings layout component/runtime anchors missing')
  }

  const replacements = [
    ['{class:"flex gap-6"}', '{class:"nyxia-settings-shell"}'],
    ['{class:"w-64 flex-shrink-0"}', '{class:"nyxia-settings-sidebar"}'],
    ['{class:"flex-1"}', '{class:"nyxia-settings-main"}'],
    ['"配置系統引擎、Cookie 與儲存資料"', '"管理系統偏好與使用者資料"'],
    ['class:"tw-surface-overlay rounded-xl p-6"', 'class:"nyxia-settings-panel-frameless"'],
  ]

  let result = code
  for (const [before, after] of replacements) {
    if (result.split(before).length !== 2) {
      throw new Error(`Settings layout anchor is not unique or missing: ${before}`)
    }
    result = result.replace(before, after)
  }

  const desktopDecl = componentDecl('DesktopWindowSettingsPanel')
  const focusDecl = componentDecl('FocusTrainingPanel')
  const setupDecl = componentDecl('TrainingSetup')
  const historyDecl = componentDecl('TrainingHistory')
  const resultDecl = componentDecl('TrainingResult')
  const bookmarkletDecl = componentDecl('BookmarkletPanel')
  const storageDecl = componentDecl('StorageDataPanel')
  const qrDecl = componentDecl('QrCodeDialog')

  const hasExtendedPanels = Boolean(
    desktopDecl &&
      focusDecl &&
      setupDecl &&
      historyDecl &&
      resultDecl &&
      bookmarkletDecl &&
      storageDecl &&
      qrDecl &&
      bookmarkletImport &&
      paginationImport
  )

  if (requireExtended && !hasExtendedPanels) {
    const missing = [
      !desktopDecl && 'DesktopWindowSettingsPanel',
      !focusDecl && 'FocusTrainingPanel',
      !setupDecl && 'TrainingSetup',
      !historyDecl && 'TrainingHistory',
      !resultDecl && 'TrainingResult',
      !bookmarkletDecl && 'BookmarkletPanel',
      !storageDecl && 'StorageDataPanel',
      !qrDecl && 'QrCodeDialog',
      !bookmarkletImport && 'bookmarkletImport',
      !paginationImport && 'paginationImport',
    ].filter(Boolean)
    throw new Error(`Settings layout extended anchors missing: ${missing.join(', ')}`)
  }

  const addition = hasExtendedPanels
    ? `
${marker}
import {
  s as __slH,
  z as __slRef,
  c as __slComputed,
  l as __slWatch,
  m as __slMounted,
  a1 as __slCustomSelect,
  G as __slToast,
  u as __slRoute,
  R as __slRouterLink,
  aD as __slStoreToRefs,
  aM as __slWindowStore,
  aN as __slGetLan,
  aP as __slSetLan,
  aQ as __slRestart,
  aO as __slCanRestart,
  I as __slConfirmDialog,
  aL as __slTrainingStore,
  aI as __slFormatDuration,
  aJ as __slFormatSignedDuration,
  aK as __slPerceivedRateRange,
  aG as __slBrandIcon,
  aH as __slStorageApi,
} from ${JSON.stringify(entry.source.value)};
import { c as __slBuildBookmarkletHref } from ${JSON.stringify(bookmarkletImport.source.value)};
import { R as __slResourcePagination } from ${JSON.stringify(paginationImport.source.value)};
import {
  createSettingsSidebarMenu as __createSettingsSidebarMenu,
  createGeneralSettingsPanel as __createGeneralSettingsPanel,
  createDesktopWindowPanel as __createDesktopWindowPanel,
  createFocusTrainingPanel as __createFocusTrainingPanel,
  createTrainingSetup as __createTrainingSetup,
  createTrainingHistory as __createTrainingHistory,
  createBookmarkletPanel as __createBookmarkletPanel,
  createStorageDataPanel as __createStorageDataPanel,
} from ${JSON.stringify(moduleUrl)};

${sidebarDecl.id.name}.setup = __createSettingsSidebarMenu({ h: __slH });
${generalDecl.id.name}.setup = __createGeneralSettingsPanel({
  h: __slH,
  CustomSelect: __slCustomSelect,
});
${desktopDecl.id.name}.setup = __createDesktopWindowPanel({
  h: __slH,
  ref: __slRef,
  computed: __slComputed,
  onMounted: __slMounted,
  useDesktopWindowStore: __slWindowStore,
  storeToRefs: __slStoreToRefs,
  useToast: __slToast,
  getLanAccess: __slGetLan,
  setLanAccess: __slSetLan,
  restartApp: __slRestart,
  canRestart: __slCanRestart,
  ConfirmDialog: __slConfirmDialog,
  QrCodeDialog: ${qrDecl.id.name},
});
${setupDecl.id.name}.setup = __createTrainingSetup({
  h: __slH,
  computed: __slComputed,
  perceivedRateRange: __slPerceivedRateRange,
});
${historyDecl.id.name}.setup = __createTrainingHistory({
  h: __slH,
  formatDuration: __slFormatDuration,
  formatSignedDuration: __slFormatSignedDuration,
});
${focusDecl.id.name}.setup = __createFocusTrainingPanel({
  h: __slH,
  useFocusTrainingStore: __slTrainingStore,
  storeToRefs: __slStoreToRefs,
  formatDuration: __slFormatDuration,
  TrainingResult: ${resultDecl.id.name},
  TrainingSetup: ${setupDecl.id.name},
  TrainingHistory: ${historyDecl.id.name},
});
${bookmarkletDecl.id.name}.setup = __createBookmarkletPanel({
  h: __slH,
  ref: __slRef,
  computed: __slComputed,
  buildBookmarkletHref: __slBuildBookmarkletHref,
  brandIcon: __slBrandIcon,
});
${storageDecl.id.name}.setup = __createStorageDataPanel({
  h: __slH,
  ref: __slRef,
  computed: __slComputed,
  watch: __slWatch,
  onMounted: __slMounted,
  storageApi: __slStorageApi,
  useToast: __slToast,
  useRoute: __slRoute,
  RouterLink: __slRouterLink,
  CustomSelect: __slCustomSelect,
  ResourcePagination: __slResourcePagination,
});
`
    : `
${marker}
import { s as __slH, a1 as __slCustomSelect } from ${JSON.stringify(entry.source.value)};
import {
  createSettingsSidebarMenu as __createSettingsSidebarMenu,
  createGeneralSettingsPanel as __createGeneralSettingsPanel,
} from ${JSON.stringify(moduleUrl)};

${sidebarDecl.id.name}.setup = __createSettingsSidebarMenu({ h: __slH });
${generalDecl.id.name}.setup = __createGeneralSettingsPanel({
  h: __slH,
  CustomSelect: __slCustomSelect,
});
`

  result = `${result}\n${addition}`
  parse(result, { sourceType: 'module' })
  return result
}

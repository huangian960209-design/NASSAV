export const LIQUID_GLASS_STORAGE_KEY = 'nyxia:ui:liquid-glass-buttons'

export const SITE_INTERACTIVE_SELECTOR = [
  'button',
  '.home-feed-actions > a',
  'a.home-feed-add',
  'a.btn',
  'a[class*="btn-"]',
  'a[class*="tw-btn-"]',
  '.nav-item.active',
  '.nav-item.router-link-exact-active',
  '.mobile-nav-item.active',
  '.mobile-nav-item.router-link-exact-active',
  '.home-feed-right > div.home-feed-panel:first-child',
  'div:has(> input.search-input)',
  'div.relative:has(> input[type="text"][placeholder*="搜尋"])',
  'div.relative:has(> input[type="text"][placeholder*="搜索"])',
  'div.relative:has(> input[type="search"])',
  'div:has(> button[title="清除評價"])',
  '[role="switch"]',
  '[role="tab"][aria-selected="true"]',
  '[data-nyxia-glass-button]',
].join(', ')

export const REPRESENTATIVE_BUTTON_SELECTOR = SITE_INTERACTIVE_SELECTOR

export const EXCLUDED_ANCESTOR_SELECTOR = [
  '.desktop-titlebar',
  'video',
  '.progress-bar',
  '.video-progress',
  '.timestamp-marker-bar',
  '.scrub-preview',
  '.subtitle-carousel',
  '[role="slider"]',
  '.home-feed-menu',
  '.custom-select-menu',
  '.dropdown-menu',
].join(', ')

export const EXCLUDED_SELF_SELECTOR = [
  '[data-liquid-glass="off"]',
  '.nyxia-color-swatch',
  '.nyxia-switch',
  '.settings-choice-card',
  '[data-settings-choice]',
  '.desktop-switch',
  '.settings-nav-item',
  '.dictionary-palette button',
  '.nyxia-profile-item',
  '.nyxia-auth-link',
  'button[title="清除評價"]',
  'button[title$=" 星"]',
  '.p-0.bg-transparent',
  '.p-0.border-none',
  '.home-feed-task-row',
  '.collection-card',
  '.wrapped-banner',
  '.actor-card',
  '.group-card',
  '.genre-card',
  '.publisher-card',
  '.series-card',
  '.resource-card-link',
  '[class$="-card"]',
  '.photo-image-button',
  '.card-cover-btn',
  '.cover-cta',
  '.modal-backdrop',
  '.sidebar-backdrop',
  '.desktop-tb-win',
  '.custom-select-option',
  '[role="menuitem"]',
  '[role="option"]',
  '[role="slider"]',
  'input',
  'textarea',
  'select',
  'option',
].join(', ')

export const PRIMARY_ACCENT_SELECTOR =
  '.home-feed-add, .btn-primary, .tw-btn-primary, .tw-btn-primary-elevated, .confirm-btn, button[type="submit"]'

export const SELECTED_GLASS_SELECTOR = [
  '[aria-selected="true"]',
  '[aria-current="page"]',
  '[aria-checked="true"][role="switch"]',
  '.nav-item.active',
  '.nav-item.router-link-exact-active',
  '.mobile-nav-item.active',
  '.mobile-nav-item.router-link-exact-active',
  '.tw-surface-overlay > button.font-semibold',
  '.nyxia-segmented-btn[aria-pressed="true"]',
  'nav[aria-label="分類子頁"] button.text-accent-primary',
  '.tab-btn.active',
  '.active-page',
  'button.border-b-2:not(.border-transparent)',
].join(', ')

export const SEARCH_CAPSULE_SELECTOR = [
  '.home-feed-right > div.home-feed-panel:first-child',
  'div:has(> input.search-input)',
  'div.relative:has(> input[type="text"][placeholder*="搜尋"])',
  'div.relative:has(> input[type="text"][placeholder*="搜索"])',
  'div.relative:has(> input[type="search"])',
  'div:has(> button[title="清除評價"])',
].join(', ')

export function isPrimaryAccentButton(el) {
  return Boolean(el && typeof el.matches === 'function' && el.matches(PRIMARY_ACCENT_SELECTOR))
}

export function classifyGlassSurfaceRole(el) {
  if (!el || typeof el.matches !== 'function') return 'clearAction'
  if (el.id === 'nyxia-liquid-glass-toggle') return 'clearAction'
  if (el.matches(SEARCH_CAPSULE_SELECTOR)) return 'searchCapsule'
  if (el.matches(SELECTED_GLASS_SELECTOR)) return 'selectedGlass'
  if (isPrimaryAccentButton(el)) return 'brandTinted'
  return 'clearAction'
}

function isUnselectedTabOrNav(el) {
  if (
    el.matches('.nav-item, .mobile-nav-item') &&
    !el.matches('.active, .router-link-exact-active, [aria-current="page"]')
  ) {
    return true
  }
  if (el.matches('.home-feed-tabs button') && !el.matches('[aria-selected="true"]')) {
    return true
  }
  if (el.matches('[role="tab"]') && !el.matches('[aria-selected="true"]')) {
    return true
  }
  if (el.matches('nav[aria-label="洞察分類"] button') && !el.matches('[aria-current="page"]')) {
    return true
  }
  if (
    el.matches('nav[aria-label="分類子頁"] button') &&
    !el.matches('.text-accent-primary, [aria-current="page"]')
  ) {
    return true
  }
  if (
    el.matches('.photo-tabs button') &&
    !el.matches('[aria-current="page"], [aria-selected="true"]')
  ) {
    return true
  }
  if (
    el.matches('.tw-surface-overlay > button') &&
    !el.matches('.font-semibold, .active, [aria-current="page"]')
  ) {
    return true
  }
  if (el.matches('.settings-nav-item') && !el.matches('.active, [aria-current="page"]')) {
    return true
  }
  if (el.matches('.nyxia-segmented-btn') && !el.matches('[aria-pressed="true"]')) {
    return true
  }
  if (el.matches('button.border-b-2.border-transparent')) {
    return true
  }
  return false
}

export function isEligibleGlassButton(el, metrics = null) {
  if (!el || typeof el.matches !== 'function') return false
  if (!el.matches(SITE_INTERACTIVE_SELECTOR)) return false
  if (el.matches(EXCLUDED_SELF_SELECTOR)) return false
  if (isUnselectedTabOrNav(el)) return false
  if (typeof el.closest === 'function' && el.closest(EXCLUDED_ANCESTOR_SELECTOR)) return false
  if (el.disabled || el.getAttribute?.('aria-disabled') === 'true') return false

  if (metrics) {
    if (metrics.display === 'none' || metrics.visibility === 'hidden') return false
    if (metrics.isInlineTextLink) return false
    const width = metrics.width ?? 0
    const height = metrics.height ?? 0
    if (width < 24 || height < 24) return false
    if (width > 640 && height > 120) return false
    if (metrics.overflow === 'hidden') return false
  }

  return true
}

export function inferGlassMaterial(bgColor, bgImage = 'none', isPrimaryAccent = false) {
  if (isPrimaryAccent) return 'tinted'
  if (bgImage && bgImage !== 'none') return 'clear'
  if (!bgColor || bgColor === 'transparent') return 'clear'
  const match = String(bgColor).match(
    /rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)(?:\s*[,/]\s*([\d.]+))?\s*\)/i
  )
  if (!match) return 'clear'
  const r = Number(match[1]) / 255
  const g = Number(match[2]) / 255
  const b = Number(match[3]) / 255
  const alpha = match[4] !== undefined ? Number(match[4]) : 1
  if (!Number.isFinite(alpha) || alpha < 0.25) return 'clear'
  const chroma = Math.max(r, g, b) - Math.min(r, g, b)
  if (alpha >= 0.75 || chroma >= 0.18) return 'tinted'
  return 'clear'
}

export function readGlassToggleStorage(storage) {
  try {
    return storage?.getItem?.(LIQUID_GLASS_STORAGE_KEY) !== '0'
  } catch {
    return true
  }
}

export function writeGlassToggleStorage(storage, enabled) {
  try {
    storage?.setItem?.(LIQUID_GLASS_STORAGE_KEY, enabled ? '1' : '0')
  } catch {
    /* Ignore storage quota or private browsing errors. */
  }
}

const IMMEDIATE_CONTAINER_SELECTOR =
  '.sidebar, .app-sidebar, .mobile-bottom-nav, .home-feed-top, header'
const BULK_CONTAINER_SELECTOR = '.card-actions, .resource-card, .pagination, .resource-pagination'

export function getGlassActivationPriority(el, role = 'clearAction') {
  if (!el) return 1
  if (el.id === 'nyxia-liquid-glass-toggle') return 0
  if (role === 'selectedGlass' || role === 'searchCapsule' || role === 'brandTinted') return 0
  if (typeof el.matches === 'function' && el.matches('.tw-back-btn')) return 0
  if (typeof el.closest === 'function') {
    if (el.closest(IMMEDIATE_CONTAINER_SELECTOR)) return 0
    if (el.closest(BULK_CONTAINER_SELECTOR)) return 2
  }
  return 1
}

function isGlassCanvasNode(node) {
  if (!node || node.nodeType !== 1) return false
  const tag = String(node.tagName || node.nodeName || '').toUpperCase()
  return tag === 'CANVAS' && node.getAttribute?.('aria-hidden') === 'true'
}

export function isGlassSelfMutation(record) {
  if (!record) return false
  const target = record.target
  if (target?.id === 'nyxia-liquid-glass-toggle') return true

  if (record.type === 'attributes') {
    const attr = record.attributeName || ''
    return (
      attr === 'data-glass-role' ||
      attr === 'data-glass-host' ||
      attr === 'data-glass-ready' ||
      attr === 'data-glass-tone'
    )
  }

  if (record.type === 'childList') {
    const isHost =
      target?.hasAttribute?.('data-glass-host') || target?.dataset?.glassHost !== undefined
    if (!isHost) return false
    const added = record.addedNodes ? [...record.addedNodes] : []
    const removed = record.removedNodes ? [...record.removedNodes] : []
    if (added.length === 0 && removed.length === 0) return true
    return added.every(isGlassCanvasNode) && removed.every(isGlassCanvasNode)
  }

  return false
}

const FAST_DIRECT_SELECTOR = [
  'button',
  '.home-feed-actions > a',
  'a.home-feed-add',
  'a.btn',
  'a[class*="btn-"]',
  'a[class*="tw-btn-"]',
  '.nav-item.active',
  '.nav-item.router-link-exact-active',
  '.mobile-nav-item.active',
  '.mobile-nav-item.router-link-exact-active',
  '.home-feed-right > div.home-feed-panel:first-child',
  '[role="switch"]',
  '[role="tab"][aria-selected="true"]',
  '[data-nyxia-glass-button]',
].join(', ')

const CAPSULE_CHILD_SELECTOR = [
  'input.search-input',
  'input[type="text"][placeholder*="搜尋"]',
  'input[type="text"][placeholder*="搜索"]',
  'input[type="search"]',
  'button[title="清除評價"]',
].join(', ')

export function collectFastInteractiveCandidates(root) {
  if (!root || typeof root.querySelectorAll !== 'function') return []
  const result = new Set()

  if (typeof root.matches === 'function' && root.matches(FAST_DIRECT_SELECTOR)) {
    result.add(root)
  }
  for (const el of root.querySelectorAll(FAST_DIRECT_SELECTOR)) {
    result.add(el)
  }

  const addCapsuleParent = (child) => {
    const parent = child?.parentElement
    if (!parent || String(parent.tagName || '').toUpperCase() !== 'DIV') return
    if (
      (typeof child.matches === 'function' &&
        (child.matches('input.search-input') || child.matches('button[title="清除評價"]'))) ||
      parent.classList?.contains('relative')
    ) {
      result.add(parent)
    }
  }

  if (typeof root.matches === 'function' && root.matches(CAPSULE_CHILD_SELECTOR)) {
    addCapsuleParent(root)
  }
  for (const child of root.querySelectorAll(CAPSULE_CHILD_SELECTOR)) {
    addCapsuleParent(child)
  }

  return [...result]
}

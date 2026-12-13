import test from 'node:test'
import assert from 'node:assert/strict'
import {
  classifyGlassSurfaceRole,
  collectFastInteractiveCandidates,
  EXCLUDED_ANCESTOR_SELECTOR,
  EXCLUDED_SELF_SELECTOR,
  getGlassActivationPriority,
  inferGlassMaterial,
  isEligibleGlassButton,
  isGlassSelfMutation,
  isPrimaryAccentButton,
  LIQUID_GLASS_STORAGE_KEY,
  readGlassToggleStorage,
  SITE_INTERACTIVE_SELECTOR,
  writeGlassToggleStorage,
} from '../src/lib/liquid-glass/button-policy.js'
import { LIQUID_GLASS_PRESETS, resolveGlassPresetOptions } from '../src/lib/liquid-glass/presets.ts'

function mockElement({
  id = '',
  matchedSelectors = [],
  closestMatches = [],
  disabled = false,
  ariaDisabled = null,
} = {}) {
  return {
    id,
    disabled,
    getAttribute(name) {
      if (name === 'aria-disabled') return ariaDisabled
      return null
    },
    matches(selector) {
      const tokens = selector.split(',').map((s) => s.trim())
      return tokens.some((token) => matchedSelectors.includes(token))
    },
    closest(selector) {
      const tokens = selector.split(',').map((s) => s.trim())
      return tokens.some((token) => closestMatches.includes(token)) ? {} : null
    },
  }
}

test('isEligibleGlassButton accepts semantic buttons, search capsules, dropdown triggers, and selected tabs/navs', () => {
  const validMetrics = {
    width: 96,
    height: 36,
    display: 'inline-flex',
    visibility: 'visible',
    overflow: 'visible',
  }
  for (const selector of [
    'button',
    '.home-feed-actions > a',
    'a.home-feed-add',
    '[role="switch"]',
    '[role="tab"][aria-selected="true"]',
    '.home-feed-right > div.home-feed-panel:first-child',
    'div:has(> input.search-input)',
    'div.relative:has(> input[type="text"][placeholder*="搜尋"])',
    'div:has(> button[title="清除評價"])',
    '[data-nyxia-glass-button]',
  ]) {
    assert.equal(
      isEligibleGlassButton(mockElement({ matchedSelectors: [selector] }), validMetrics),
      true,
      `Expected ${selector} to be eligible`
    )
  }

  // Selected homepage tab, Insights tab, active nav, and active settings nav are eligible
  assert.equal(
    isEligibleGlassButton(
      mockElement({
        matchedSelectors: ['button', '.home-feed-tabs button', '[aria-selected="true"]'],
      }),
      validMetrics
    ),
    true
  )
  assert.equal(
    isEligibleGlassButton(
      mockElement({
        matchedSelectors: ['button', 'nav[aria-label="洞察分類"] button', '[aria-current="page"]'],
      }),
      validMetrics
    ),
    true
  )
  assert.equal(
    isEligibleGlassButton(
      mockElement({
        matchedSelectors: ['button', '.tw-surface-overlay > button', '.font-semibold'],
      }),
      validMetrics
    ),
    true
  )
  assert.equal(
    isEligibleGlassButton(
      mockElement({ matchedSelectors: ['.nav-item.active', '.nav-item', '.active'] }),
      validMetrics
    ),
    true
  )
  assert.equal(
    isEligibleGlassButton(
      mockElement({ matchedSelectors: ['button', 'button.border-b-2'] }),
      validMetrics
    ),
    true
  )
  // Wide 900x48 search bars must remain eligible
  assert.equal(
    isEligibleGlassButton(
      mockElement({
        matchedSelectors: ['div.relative:has(> input[type="text"][placeholder*="搜尋"])'],
      }),
      { ...validMetrics, width: 900, height: 48 }
    ),
    true
  )

  assert.ok(SITE_INTERACTIVE_SELECTOR.includes('div:has(> input.search-input)'))
})

test('isEligibleGlassButton excludes unselected tabs/navs, task rows, titlebar, info cards, sliders, and menu options', () => {
  const validMetrics = {
    width: 96,
    height: 36,
    display: 'inline-flex',
    visibility: 'visible',
    overflow: 'visible',
  }

  // Unselected tabs & navs must stay clean
  for (const unselected of [
    ['button', '.home-feed-tabs button'],
    ['button', 'nav[aria-label="洞察分類"] button'],
    ['button', 'nav[aria-label="分類子頁"] button'],
    ['button', '.photo-tabs button'],
    ['button', '.tw-surface-overlay > button'],
    ['button', '.settings-nav-item'],
    ['button', '.nav-item'],
    ['button', '.mobile-nav-item'],
    ['button', 'button.border-b-2', 'button.border-b-2.border-transparent'],
  ]) {
    assert.equal(
      isEligibleGlassButton(mockElement({ matchedSelectors: unselected }), validMetrics),
      false,
      `Expected unselected ${unselected.join(' ')} to be excluded`
    )
  }

  // Task rows, clickable info cards, and titlebar icons must be excluded
  assert.equal(
    isEligibleGlassButton(
      mockElement({ matchedSelectors: ['button', '.home-feed-task-row'] }),
      validMetrics
    ),
    false
  )
  assert.equal(
    isEligibleGlassButton(
      mockElement({ matchedSelectors: ['button', '.collection-card'] }),
      validMetrics
    ),
    false
  )
  assert.equal(
    isEligibleGlassButton(
      mockElement({ matchedSelectors: ['button', '.wrapped-banner'] }),
      validMetrics
    ),
    false
  )
  assert.equal(
    isEligibleGlassButton(
      mockElement({ matchedSelectors: ['button'], closestMatches: ['.desktop-titlebar'] }),
      validMetrics
    ),
    false
  )

  for (const ancestor of [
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
  ]) {
    assert.equal(
      isEligibleGlassButton(
        mockElement({ matchedSelectors: ['button'], closestMatches: [ancestor] }),
        validMetrics
      ),
      false,
      `Expected ancestor ${ancestor} to be excluded`
    )
  }

  assert.equal(
    isEligibleGlassButton(
      mockElement({ matchedSelectors: ['button', 'button[title="清除評價"]'] }),
      validMetrics
    ),
    false
  )
  assert.equal(
    isEligibleGlassButton(
      mockElement({ matchedSelectors: ['button', 'button[title$=" 星"]'] }),
      validMetrics
    ),
    false
  )
  assert.equal(
    isEligibleGlassButton(
      mockElement({ matchedSelectors: ['button', '.p-0.bg-transparent'] }),
      validMetrics
    ),
    false
  )
  assert.equal(
    isEligibleGlassButton(mockElement({ matchedSelectors: ['button'] }), {
      ...validMetrics,
      isInlineTextLink: true,
    }),
    false
  )
  assert.equal(
    isEligibleGlassButton(
      mockElement({ matchedSelectors: ['button'], disabled: true }),
      validMetrics
    ),
    false
  )
  assert.equal(
    isEligibleGlassButton(mockElement({ matchedSelectors: ['button'] }), {
      ...validMetrics,
      width: 20,
    }),
    false
  )
  assert.equal(
    isEligibleGlassButton(mockElement({ matchedSelectors: ['button'] }), {
      ...validMetrics,
      width: 720,
      height: 180,
    }),
    false
  )
  assert.equal(
    isEligibleGlassButton(mockElement({ matchedSelectors: ['button'] }), {
      ...validMetrics,
      overflow: 'hidden',
    }),
    false
  )
  assert.equal(
    isEligibleGlassButton(
      mockElement({ matchedSelectors: ['button', '.nyxia-color-swatch'] }),
      validMetrics
    ),
    false
  )
  assert.equal(
    isEligibleGlassButton(
      mockElement({ matchedSelectors: ['button', '.nyxia-switch'] }),
      validMetrics
    ),
    false
  )
  assert.equal(
    isEligibleGlassButton(
      mockElement({ matchedSelectors: ['button', '.settings-choice-card'] }),
      validMetrics
    ),
    false
  )
  assert.equal(
    isEligibleGlassButton(
      mockElement({ matchedSelectors: ['button', '.desktop-switch'] }),
      validMetrics
    ),
    false
  )
  assert.equal(
    isEligibleGlassButton(
      mockElement({ matchedSelectors: ['button', '.settings-nav-item', '.active'] }),
      validMetrics
    ),
    false
  )
  assert.equal(
    isEligibleGlassButton(
      mockElement({ matchedSelectors: ['button', '.nyxia-profile-item'] }),
      validMetrics
    ),
    false
  )
  assert.equal(
    isEligibleGlassButton(
      mockElement({ matchedSelectors: ['button', '.nyxia-auth-link'] }),
      validMetrics
    ),
    false
  )
  assert.equal(
    isEligibleGlassButton(
      mockElement({ matchedSelectors: ['button', '.nyxia-segmented-btn'] }),
      validMetrics
    ),
    false
  )
  assert.equal(
    isEligibleGlassButton(
      mockElement({
        matchedSelectors: [
          'button',
          '.nyxia-segmented-btn',
          '[aria-pressed="true"]',
          '.nyxia-segmented-btn[aria-pressed="true"]',
        ],
      }),
      validMetrics
    ),
    true
  )
  assert.equal(
    classifyGlassSurfaceRole(
      mockElement({
        matchedSelectors: [
          'button',
          '.nyxia-segmented-btn',
          '.nyxia-segmented-btn[aria-pressed="true"]',
        ],
      })
    ),
    'selectedGlass'
  )
  assert.ok(EXCLUDED_ANCESTOR_SELECTOR.includes('.desktop-titlebar'))
  assert.ok(EXCLUDED_SELF_SELECTOR.includes('.collection-card'))
})

test('classifyGlassSurfaceRole maps site-wide controls to frozen baseline roles', () => {
  assert.equal(
    classifyGlassSurfaceRole(mockElement({ matchedSelectors: ['.home-feed-add'] })),
    'brandTinted'
  )
  assert.equal(
    classifyGlassSurfaceRole(mockElement({ matchedSelectors: ['.confirm-btn'] })),
    'brandTinted'
  )
  assert.equal(
    classifyGlassSurfaceRole(mockElement({ matchedSelectors: ['button[type="submit"]'] })),
    'brandTinted'
  )
  assert.equal(
    classifyGlassSurfaceRole(mockElement({ matchedSelectors: ['[aria-selected="true"]'] })),
    'selectedGlass'
  )
  assert.equal(
    classifyGlassSurfaceRole(
      mockElement({
        matchedSelectors: [
          'button',
          'button.border-b-2',
          'button.border-b-2:not(.border-transparent)',
        ],
      })
    ),
    'selectedGlass'
  )
  assert.equal(
    classifyGlassSurfaceRole(
      mockElement({ matchedSelectors: ['button', '.nav-item.active', '.nav-item', '.active'] })
    ),
    'selectedGlass'
  )
  assert.equal(
    classifyGlassSurfaceRole(
      mockElement({ matchedSelectors: ['.tw-surface-overlay > button.font-semibold'] })
    ),
    'selectedGlass'
  )
  assert.equal(
    classifyGlassSurfaceRole(mockElement({ matchedSelectors: ['div:has(> input.search-input)'] })),
    'searchCapsule'
  )
  assert.equal(
    classifyGlassSurfaceRole(
      mockElement({
        matchedSelectors: ['div.relative:has(> input[type="text"][placeholder*="搜尋"])'],
      })
    ),
    'searchCapsule'
  )
  assert.equal(
    classifyGlassSurfaceRole(
      mockElement({ matchedSelectors: ['div:has(> button[title="清除評價"])'] })
    ),
    'searchCapsule'
  )
  assert.equal(
    classifyGlassSurfaceRole(
      mockElement({ matchedSelectors: ['button', '.custom-select-button'] })
    ),
    'clearAction'
  )
  assert.equal(
    classifyGlassSurfaceRole(
      mockElement({
        id: 'nyxia-liquid-glass-toggle',
        matchedSelectors: ['[data-nyxia-glass-button]'],
      })
    ),
    'clearAction'
  )
})

test('centralized presets preserve frozen neutral clear WebGL2 baseline with no brand tint', () => {
  for (const role of Object.keys(LIQUID_GLASS_PRESETS)) {
    const opts = resolveGlassPresetOptions(role)
    assert.equal(opts.material, 'clear', `${role} must use clear material for refraction`)
    assert.equal(opts.optics?.tintColor, undefined, `${role} must not inject brand tintColor`)
    assert.equal(
      opts.optics?.dark?.tintColor,
      undefined,
      `${role} dark must not inject brand tintColor`
    )
    assert.ok((opts.tint ?? 1) <= 0.3, `${role} tint should stay translucent`)
    assert.ok((opts.optics?.bevel ?? 1) < 0.6, `${role} bevel should be thin`)
    assert.ok((opts.optics?.inner ?? 1) < 0.35, `${role} inner shading should avoid sunken plastic`)
  }
  const search = resolveGlassPresetOptions('searchCapsule')
  assert.equal(search.pull, false)
})

test('inferGlassMaterial chooses tinted for opaque/colored backgrounds and clear for transparent/subtle ones', () => {
  assert.equal(inferGlassMaterial('transparent'), 'clear')
  assert.equal(inferGlassMaterial('rgba(0, 0, 0, 0)'), 'clear')
  assert.equal(inferGlassMaterial('rgba(255, 255, 255, 0.12)'), 'clear')
  assert.equal(inferGlassMaterial('rgb(50, 145, 255)'), 'tinted')
  assert.equal(inferGlassMaterial('rgba(50, 145, 255, 0.85)'), 'tinted')
  assert.equal(inferGlassMaterial('rgba(239, 68, 68, 0.5)'), 'tinted')
  assert.equal(
    inferGlassMaterial('rgb(50, 145, 255)', 'linear-gradient(90deg, #f43f5e, #ec4899)'),
    'clear'
  )
  assert.equal(
    inferGlassMaterial('rgb(50, 145, 255)', 'linear-gradient(90deg, #f43f5e, #ec4899)', true),
    'tinted'
  )
  assert.equal(isPrimaryAccentButton(mockElement({ matchedSelectors: ['.home-feed-add'] })), true)
  assert.equal(
    isPrimaryAccentButton(mockElement({ matchedSelectors: ['.home-feed-actions button'] })),
    false
  )
})

test('toggle storage defaults to enabled and persists 0/1', () => {
  const store = new Map()
  const storage = {
    getItem: (key) => (store.has(key) ? store.get(key) : null),
    setItem: (key, val) => store.set(key, String(val)),
  }

  assert.equal(readGlassToggleStorage(storage), true)
  writeGlassToggleStorage(storage, false)
  assert.equal(store.get(LIQUID_GLASS_STORAGE_KEY), '0')
  assert.equal(readGlassToggleStorage(storage), false)
  writeGlassToggleStorage(storage, true)
  assert.equal(store.get(LIQUID_GLASS_STORAGE_KEY), '1')
  assert.equal(readGlassToggleStorage(storage), true)
})

test('getGlassActivationPriority orders Tier 0 immediate, Tier 1 normal, and Tier 2 bulk card actions', () => {
  assert.equal(
    getGlassActivationPriority(mockElement({ id: 'nyxia-liquid-glass-toggle' }), 'clearAction'),
    0
  )
  assert.equal(getGlassActivationPriority(mockElement(), 'selectedGlass'), 0)
  assert.equal(getGlassActivationPriority(mockElement(), 'searchCapsule'), 0)
  assert.equal(getGlassActivationPriority(mockElement(), 'brandTinted'), 0)
  assert.equal(
    getGlassActivationPriority(mockElement({ matchedSelectors: ['.tw-back-btn'] }), 'clearAction'),
    0
  )
  assert.equal(
    getGlassActivationPriority(
      mockElement({
        closestMatches: ['.sidebar'],
      }),
      'clearAction'
    ),
    0
  )
  assert.equal(
    getGlassActivationPriority(
      mockElement({
        closestMatches: ['.card-actions'],
      }),
      'clearAction'
    ),
    2
  )
  assert.equal(getGlassActivationPriority(mockElement(), 'clearAction'), 1)
})

test('isGlassSelfMutation ignores glass canvas and data-glass-* attribute mutations', () => {
  const glassHost = {
    id: '',
    hasAttribute: (name) => name === 'data-glass-host',
  }
  const glassCanvas = {
    nodeType: 1,
    tagName: 'CANVAS',
    getAttribute: (name) => (name === 'aria-hidden' ? 'true' : null),
  }
  const realSpan = {
    nodeType: 1,
    tagName: 'SPAN',
    getAttribute: () => null,
  }

  assert.equal(
    isGlassSelfMutation({
      type: 'attributes',
      target: glassHost,
      attributeName: 'data-glass-role',
    }),
    true
  )
  assert.equal(
    isGlassSelfMutation({
      type: 'attributes',
      target: glassHost,
      attributeName: 'data-glass-ready',
    }),
    true
  )
  assert.equal(
    isGlassSelfMutation({
      type: 'attributes',
      target: { id: 'nyxia-liquid-glass-toggle' },
      attributeName: 'aria-pressed',
    }),
    true
  )
  assert.equal(
    isGlassSelfMutation({
      type: 'attributes',
      target: glassHost,
      attributeName: 'class',
    }),
    false
  )
  assert.equal(
    isGlassSelfMutation({
      type: 'childList',
      target: glassHost,
      addedNodes: [glassCanvas],
      removedNodes: [],
    }),
    true
  )
  assert.equal(
    isGlassSelfMutation({
      type: 'childList',
      target: glassHost,
      addedNodes: [realSpan],
      removedNodes: [],
    }),
    false
  )
})

test('collectFastInteractiveCandidates collects direct buttons and search/rating capsule parents without :has()', () => {
  const btn = { tagName: 'BUTTON', matches: () => false }
  const searchWrapper = {
    tagName: 'DIV',
    classList: { contains: (c) => c === 'relative' },
  }
  const searchInput = {
    tagName: 'INPUT',
    parentElement: searchWrapper,
    matches: (sel) => sel === 'input[type="search"]',
  }
  const plainWrapper = {
    tagName: 'DIV',
    classList: { contains: () => false },
  }
  const nonRelativeSearchInput = {
    tagName: 'INPUT',
    parentElement: plainWrapper,
    matches: (sel) => sel === 'input[type="search"]',
  }
  const ratingWrapper = {
    tagName: 'DIV',
    classList: { contains: () => false },
  }
  const clearBtn = {
    tagName: 'BUTTON',
    parentElement: ratingWrapper,
    matches: (sel) => sel === 'button[title="清除評價"]',
  }

  const root = {
    matches: () => false,
    querySelectorAll: (sel) => {
      if (sel.includes('.home-feed-actions')) return [btn, clearBtn]
      if (sel.includes('input.search-input')) return [searchInput, nonRelativeSearchInput, clearBtn]
      return []
    },
  }

  const found = collectFastInteractiveCandidates(root)
  assert.equal(found.includes(btn), true)
  assert.equal(found.includes(searchWrapper), true)
  assert.equal(found.includes(plainWrapper), false)
  assert.equal(found.includes(ratingWrapper), true)
  assert.equal(found.includes(clearBtn), true)
})

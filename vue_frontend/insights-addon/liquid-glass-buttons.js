import {
  attachGlassSurface,
  ensureGlassStyles,
  getGlassDiagnostics,
  resolveGlassPresetOptions,
} from '../src/lib/liquid-glass/index.ts'
import {
  classifyGlassSurfaceRole,
  collectFastInteractiveCandidates,
  getGlassActivationPriority,
  isEligibleGlassButton,
  isGlassSelfMutation,
  LIQUID_GLASS_STORAGE_KEY,
  readGlassToggleStorage,
  writeGlassToggleStorage,
} from '../src/lib/liquid-glass/button-policy.js'

const TOGGLE_ID = 'nyxia-liquid-glass-toggle'
const ATTACH_BUDGET_MS = 6
const MAX_ATTACH_NORMAL = 4
const MAX_ATTACH_TIER0 = 8
const INTERACTION_YIELD_MS = 80

function createToggleButton(doc, initialEnabled, onToggle) {
  const existing = doc.getElementById(TOGGLE_ID)
  if (existing) existing.remove()

  const button = doc.createElement('button')
  button.id = TOGGLE_ID
  button.type = 'button'
  button.className = 'nyxia-glass-toggle'
  button.setAttribute('data-nyxia-glass-button', '')
  button.setAttribute('aria-pressed', String(initialEnabled))
  button.innerHTML = `
    <svg class="w-4 h-4 shrink-0" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <rect x="3" y="4" width="14" height="12" rx="6" />
      <path d="M7.5 8.25c1-.75 2.5-.75 3.5 0" />
    </svg>
    <span class="nyxia-glass-toggle-label"></span>
  `
  const syncLabel = (enabled) => {
    button.setAttribute('aria-pressed', String(enabled))
    button.title = enabled
      ? '液態玻璃按鈕：開啟（點擊切回原 UI）'
      : '液態玻璃按鈕：關閉（點擊開啟）'
    const label = button.querySelector('.nyxia-glass-toggle-label')
    if (label) label.textContent = enabled ? '玻璃按鈕：開' : '玻璃按鈕：關'
  }
  syncLabel(initialEnabled)
  button.addEventListener('click', onToggle)
  const mountRoot = doc.getElementById('app') || doc.body
  mountRoot.appendChild(button)
  return { button, syncLabel }
}

function measureMetrics(el) {
  const rect = el.getBoundingClientRect()
  const style = getComputedStyle(el)
  const isTransparentBg =
    style.backgroundColor === 'transparent' ||
    style.backgroundColor === 'rgba(0, 0, 0, 0)' ||
    style.backgroundColor.endsWith(', 0)')
  const isZeroPadding =
    parseFloat(style.paddingTop) === 0 &&
    parseFloat(style.paddingRight) === 0 &&
    parseFloat(style.paddingBottom) === 0 &&
    parseFloat(style.paddingLeft) === 0
  const isZeroBorder = (parseFloat(style.borderTopWidth) || 0) === 0
  const isInlineTextLink =
    el.tagName === 'BUTTON' &&
    isZeroPadding &&
    isZeroBorder &&
    isTransparentBg &&
    style.backgroundImage === 'none' &&
    !el.querySelector('svg')

  return {
    width: rect.width,
    height: rect.height,
    onScreen:
      rect.bottom > 0 &&
      rect.top < (window.innerHeight || 900) &&
      rect.right > 0 &&
      rect.left < (window.innerWidth || 1440),
    display: style.display,
    visibility: style.visibility,
    overflow: style.overflow,
    isInlineTextLink,
  }
}

export function installLiquidGlassButtons({
  router,
  win = window,
  doc = document,
  showToggle = true,
} = {}) {
  ensureGlassStyles()
  let enabled = readGlassToggleStorage(win.localStorage)
  doc.documentElement.dataset.nyxiaLiquidGlass = enabled ? 'on' : 'off'

  const surfaces = new Map()
  const tracked = new Map()
  const pendingQueue = new Set()
  const dirtyElements = new Set()
  const dirtySubtrees = new Set()

  let needsFullScan = true
  let syncRafId = 0
  let queueRafId = 0
  let routeRaf1 = 0
  let routeRaf2 = 0
  let mutationTimer = 0
  let stopped = false
  let lastInteractionAt = 0

  const perf = {
    lastSyncMs: 0,
    maxSyncMs: 0,
    fullScans: 0,
    incrementalScans: 0,
    observerCallbacks: 0,
  }

  const detachEntry = (el, entry) => {
    entry.handle.detach()
    delete el.dataset.glassRole
  }

  const detachSurface = (el) => {
    const entry = surfaces.get(el)
    if (!entry) return
    detachEntry(el, entry)
    surfaces.delete(el)
  }

  const untrackElement = (el) => {
    pendingQueue.delete(el)
    const info = tracked.get(el)
    if (info) {
      tracked.delete(el)
      viewportObserver?.unobserve(el)
    }
    detachSurface(el)
    if (el instanceof HTMLElement) delete el.dataset.glassRole
  }

  const cancelPendingTimers = () => {
    if (syncRafId > 0) {
      cancelAnimationFrame(syncRafId)
    }
    syncRafId = 0
    if (queueRafId) {
      cancelAnimationFrame(queueRafId)
      queueRafId = 0
    }
    if (routeRaf1) {
      cancelAnimationFrame(routeRaf1)
      routeRaf1 = 0
    }
    if (routeRaf2) {
      cancelAnimationFrame(routeRaf2)
      routeRaf2 = 0
    }
    if (mutationTimer) {
      clearTimeout(mutationTimer)
      mutationTimer = 0
    }
  }

  const detachAll = () => {
    cancelPendingTimers()
    pendingQueue.clear()
    dirtyElements.clear()
    dirtySubtrees.clear()
    for (const el of tracked.keys()) {
      viewportObserver?.unobserve(el)
      if (el instanceof HTMLElement) delete el.dataset.glassRole
    }
    tracked.clear()
    for (const [el, entry] of surfaces) {
      detachEntry(el, entry)
    }
    surfaces.clear()
  }

  const scheduleQueue = () => {
    if (!stopped && enabled && pendingQueue.size && !queueRafId) {
      queueRafId = requestAnimationFrame(drainQueue)
    }
  }

  const attachNow = (el, info) => {
    pendingQueue.delete(el)
    const existing = surfaces.get(el)
    if (existing) {
      if (existing.role === info.role) return
      detachEntry(el, existing)
      surfaces.delete(el)
    }
    if (el.dataset.glassRole !== info.role) el.dataset.glassRole = info.role
    const handle = attachGlassSurface(el, resolveGlassPresetOptions(info.role))
    surfaces.set(el, { handle, role: info.role })
  }

  const enqueueVisible = (el) => {
    if (!enabled || stopped) return
    const info = tracked.get(el)
    if (!info || !info.inViewport || !info.role) return
    const existing = surfaces.get(el)
    if (existing && existing.role === info.role) return
    // Controls actually on screen are attached right now, before the browser paints, so
    // the old look is never shown. Only the off-screen margin goes through the budgeted queue.
    if (info.onScreen) {
      attachNow(el, info)
      return
    }
    pendingQueue.add(el)
    scheduleQueue()
  }

  // Batch-read geometry & computed styles ONLY for elements that entered the viewport.
  const evaluateVisibleBatch = (elements) => {
    if (!elements.length || stopped || !enabled) return
    const t0 = performance.now()

    // Read pass
    const evaluated = []
    const toRemove = []
    for (const el of elements) {
      if (!(el instanceof HTMLElement) || !el.isConnected) {
        toRemove.push(el)
        continue
      }
      if (!isEligibleGlassButton(el)) {
        toRemove.push(el)
        continue
      }
      const metrics = measureMetrics(el)
      if (!isEligibleGlassButton(el, metrics)) {
        toRemove.push(el)
        continue
      }
      const role = classifyGlassSurfaceRole(el)
      const priority = getGlassActivationPriority(el, role)
      evaluated.push({ el, role, priority, onScreen: metrics.onScreen })
    }

    // Write pass
    for (const el of toRemove) {
      untrackElement(el)
    }

    for (const { el, role, priority, onScreen } of evaluated) {
      if (el.dataset.glassRole !== role) {
        el.dataset.glassRole = role
      }
      const info = tracked.get(el)
      if (info) {
        info.role = role
        info.priority = priority
        info.inViewport = true
        info.onScreen = onScreen
      }
      const existing = surfaces.get(el)
      if (existing && existing.role !== role) {
        detachEntry(el, existing)
        surfaces.delete(el)
      }
      enqueueVisible(el)
    }

    const dt = Math.round((performance.now() - t0) * 100) / 100
    perf.lastSyncMs = dt
    if (dt > perf.maxSyncMs) perf.maxSyncMs = dt
  }

  const viewportObserver =
    typeof IntersectionObserver !== 'undefined'
      ? new IntersectionObserver(
          (records) => {
            if (!enabled || stopped) return
            const entering = []
            for (const rec of records) {
              const el = rec.target
              const info = tracked.get(el)
              if (!info) continue
              info.inViewport = rec.isIntersecting
              if (rec.isIntersecting) {
                if (info.role) enqueueVisible(el)
                else entering.push(el)
              } else {
                pendingQueue.delete(el)
              }
            }
            if (entering.length) evaluateVisibleBatch(entering)
          },
          { rootMargin: '160px 0px' }
        )
      : null

  const drainQueue = () => {
    queueRafId = 0
    if (stopped || !enabled || !pendingQueue.size) return

    const now = performance.now()
    const userInteracting = now - lastInteractionAt < INTERACTION_YIELD_MS

    const batch = []
    for (const el of pendingQueue) {
      if (!el.isConnected) {
        pendingQueue.delete(el)
        untrackElement(el)
        continue
      }
      const info = tracked.get(el)
      if (!info || !info.inViewport || !info.role) {
        pendingQueue.delete(el)
        continue
      }
      batch.push({ el, info })
    }

    batch.sort((a, b) => a.info.priority - b.info.priority)

    const start = performance.now()
    let attachedThisFrame = 0

    for (const { el, info } of batch) {
      if (userInteracting && info.priority > 0) break
      const limit = info.priority === 0 ? MAX_ATTACH_TIER0 : MAX_ATTACH_NORMAL
      if (attachedThisFrame >= limit) break
      if (attachedThisFrame > 0 && performance.now() - start >= ATTACH_BUDGET_MS) break

      pendingQueue.delete(el)

      const existing = surfaces.get(el)
      if (existing) {
        if (existing.role === info.role) continue
        detachEntry(el, existing)
        surfaces.delete(el)
      }

      if (el.dataset.glassRole !== info.role) {
        el.dataset.glassRole = info.role
      }
      const handle = attachGlassSurface(el, resolveGlassPresetOptions(info.role))
      surfaces.set(el, { handle, role: info.role })
      attachedThisFrame += 1
    }

    if (pendingQueue.size) scheduleQueue()
  }

  const pruneDisconnected = () => {
    for (const [el, entry] of surfaces) {
      if (!el.isConnected) {
        detachEntry(el, entry)
        surfaces.delete(el)
      }
    }
    for (const el of tracked.keys()) {
      if (!el.isConnected) {
        pendingQueue.delete(el)
        tracked.delete(el)
        viewportObserver?.unobserve(el)
      }
    }
  }

  const collectCandidates = () => {
    if (needsFullScan) {
      needsFullScan = false
      dirtyElements.clear()
      dirtySubtrees.clear()
      perf.fullScans += 1
      return collectFastInteractiveCandidates(doc)
    }

    perf.incrementalScans += 1
    const set = new Set()
    for (const el of dirtyElements) {
      if (el instanceof HTMLElement && el.isConnected) set.add(el)
    }
    for (const root of dirtySubtrees) {
      if (!(root instanceof HTMLElement) || !root.isConnected) continue
      for (const el of collectFastInteractiveCandidates(root)) {
        set.add(el)
      }
    }
    dirtyElements.clear()
    dirtySubtrees.clear()
    return [...set]
  }

  const sync = () => {
    syncRafId = 0
    if (stopped) return
    if (!enabled) {
      detachAll()
      return
    }

    const t0 = performance.now()
    const isFull = needsFullScan
    pruneDisconnected()

    const candidates = collectCandidates()

    // DOM-only pre-filter: ZERO getBoundingClientRect / getComputedStyle calls here.
    const passing = []
    const toRemove = []
    const alreadyVisible = []

    for (const el of candidates) {
      if (!(el instanceof HTMLElement) || !el.isConnected) continue
      if (!isEligibleGlassButton(el)) {
        toRemove.push(el)
        continue
      }
      passing.push(el)
    }

    if (isFull) {
      const passingSet = new Set(passing)
      for (const el of [...tracked.keys()]) {
        if (!passingSet.has(el)) untrackElement(el)
      }
    }

    for (const el of toRemove) {
      untrackElement(el)
    }

    // Rect-only read pass (layout is clean after the first read, no writes in between),
    // so visible controls are classified this frame instead of waiting for IntersectionObserver.
    const viewportHeight = win.innerHeight || 900
    for (const el of passing) {
      const prev = tracked.get(el)
      if (!prev) {
        let inView = !viewportObserver
        if (viewportObserver) {
          const rect = el.getBoundingClientRect()
          inView = rect.bottom >= -160 && rect.top <= viewportHeight + 160
        }
        tracked.set(el, { role: null, priority: 1, inViewport: inView })
        if (viewportObserver) viewportObserver.observe(el)
        if (inView) alreadyVisible.push(el)
      } else if (prev.inViewport) {
        alreadyVisible.push(el)
      }
    }

    const dt = Math.round((performance.now() - t0) * 100) / 100
    perf.lastSyncMs = dt
    if (dt > perf.maxSyncMs) perf.maxSyncMs = dt

    if (alreadyVisible.length) {
      evaluateVisibleBatch(alreadyVisible)
    }
  }

  const scheduleSync = () => {
    if (stopped || syncRafId) return
    syncRafId = -1
    // A microtask runs before the browser paints, so new controls get glass in their first frame.
    queueMicrotask(() => {
      if (syncRafId !== -1) return
      sync()
    })
  }

  const refreshAll = () => {
    needsFullScan = true
    scheduleSync()
  }

  let syncToggleUi = () => {}
  const applyEnabled = (next, { persist = true } = {}) => {
    const target = Boolean(next)
    if (target === enabled) return enabled
    enabled = target
    doc.documentElement.dataset.nyxiaLiquidGlass = enabled ? 'on' : 'off'
    if (persist) writeGlassToggleStorage(win.localStorage, enabled)
    syncToggleUi(enabled)
    if (!enabled) detachAll()
    else refreshAll()
    return enabled
  }

  const setEnabled = (next) => applyEnabled(next, { persist: true })
  const toggle = () => setEnabled(!enabled)

  const toggleUi = showToggle ? createToggleButton(doc, enabled, toggle) : null
  if (toggleUi) syncToggleUi = toggleUi.syncLabel

  const onStorage = (event) => {
    if (event.key === LIQUID_GLASS_STORAGE_KEY) {
      applyEnabled(readGlassToggleStorage(win.localStorage), { persist: false })
    }
  }
  win.addEventListener('storage', onStorage)

  const markInteraction = () => {
    lastInteractionAt = performance.now()
  }
  win.addEventListener('pointerdown', markInteraction, { passive: true, capture: true })
  win.addEventListener('keydown', markInteraction, { passive: true, capture: true })
  win.addEventListener('scroll', markInteraction, { passive: true, capture: true })

  const detachSubtree = (node) => {
    if (!(node instanceof HTMLElement)) return
    if (tracked.has(node) || surfaces.has(node)) {
      untrackElement(node)
    }
    for (const [el] of [...tracked]) {
      if (node.contains(el)) untrackElement(el)
    }
  }

  const observer = new MutationObserver((records) => {
    if (!enabled || stopped) return
    let hasMeaningful = false
    for (const rec of records) {
      if (isGlassSelfMutation(rec)) continue
      hasMeaningful = true
      if (rec.type === 'attributes') {
        if (rec.target instanceof HTMLElement) dirtyElements.add(rec.target)
      } else if (rec.type === 'childList') {
        for (const n of rec.removedNodes) detachSubtree(n)
        for (const n of rec.addedNodes) {
          if (n instanceof HTMLElement) dirtySubtrees.add(n)
        }
      }
    }
    if (!hasMeaningful) return
    perf.observerCallbacks += 1
    scheduleSync()
  })

  observer.observe(doc.body, {
    subtree: true,
    childList: true,
    attributes: true,
    attributeFilter: [
      'class',
      'disabled',
      'aria-disabled',
      'aria-selected',
      'aria-current',
      'aria-checked',
      'aria-expanded',
      'aria-pressed',
      'data-liquid-glass',
    ],
  })

  const stopRoute = router?.afterEach
    ? router.afterEach(() => {
        cancelPendingTimers()
        pendingQueue.clear()
        dirtyElements.clear()
        dirtySubtrees.clear()
        pruneDisconnected()
        needsFullScan = true
        scheduleSync()
      })
    : () => {}

  win.__nyxiaLiquidGlass = {
    isEnabled: () => enabled,
    setEnabled,
    toggle,
    refresh: refreshAll,
    getStats: () => {
      const byRole = {}
      let readySurfaces = 0
      for (const entry of surfaces.values()) {
        byRole[entry.role] = (byRole[entry.role] || 0) + 1
        if (entry.handle.isReady()) readySurfaces++
      }
      const diag = getGlassDiagnostics()
      return {
        enabled,
        activeSurfaces: surfaces.size,
        trackedElements: tracked.size,
        queuedAttachments: pendingQueue.size,
        readySurfaces,
        byRole,
        perf: { ...perf },
        diagnostics: diag,
      }
    },
  }

  refreshAll()

  return () => {
    stopped = true
    cancelPendingTimers()
    observer.disconnect()
    viewportObserver?.disconnect()
    win.removeEventListener('storage', onStorage)
    win.removeEventListener('pointerdown', markInteraction, { capture: true })
    win.removeEventListener('keydown', markInteraction, { capture: true })
    win.removeEventListener('scroll', markInteraction, { capture: true })
    stopRoute()
    detachAll()
    toggleUi?.button.remove()
    delete doc.documentElement.dataset.nyxiaLiquidGlass
    if (win.__nyxiaLiquidGlass) delete win.__nyxiaLiquidGlass
  }
}

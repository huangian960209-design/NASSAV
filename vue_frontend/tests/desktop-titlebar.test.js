import assert from 'node:assert/strict'
import test from 'node:test'
import { installDesktopTitlebar } from '../insights-addon/desktop-titlebar.js'

function createFakeClassList(initial = []) {
  const set = new Set(initial)
  return {
    add(...names) {
      for (const n of names) set.add(n)
    },
    remove(...names) {
      for (const n of names) set.delete(n)
    },
    toggle(name, force) {
      if (force === undefined) {
        if (set.has(name)) {
          set.delete(name)
          return false
        }
        set.add(name)
        return true
      }
      if (force) set.add(name)
      else set.delete(name)
      return Boolean(force)
    },
    contains(name) {
      return set.has(name)
    },
  }
}

function createFakeElement(tag) {
  const attrs = new Map()
  const listeners = new Map()
  const el = {
    tagName: tag.toUpperCase(),
    id: '',
    className: '',
    hidden: false,
    disabled: false,
    style: {},
    children: [],
    classList: createFakeClassList(),
    _innerHTML: '',
    _selectors: new Map(),
    setAttribute(name, value) {
      attrs.set(name, String(value))
    },
    getAttribute(name) {
      return attrs.has(name) ? attrs.get(name) : null
    },
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, new Set())
      listeners.get(type).add(fn)
    },
    removeEventListener(type, fn) {
      listeners.get(type)?.delete(fn)
    },
    dispatchEvent(event) {
      for (const fn of listeners.get(event.type) || []) fn(event)
    },
    appendChild(child) {
      el.children.push(child)
      return child
    },
    remove() {
      el._removed = true
    },
    contains(target) {
      return target === el || el.children.includes(target)
    },
    getBoundingClientRect() {
      return { top: 0, left: 12, right: 120, bottom: 32 }
    },
    querySelector(selector) {
      return el._selectors.get(selector) || null
    },
    set innerHTML(val) {
      el._innerHTML = val
      if (tag === 'header') {
        for (const sel of [
          '[data-tb="home"]',
          '[data-tb="nav-menu"]',
          '[data-tb="sidebar-toggle"]',
          '[data-tb="back"]',
          '[data-tb="forward"]',
          '[data-tb="search"]',
          '[data-tb="more-menu"]',
          '[data-tb-menu="nav"]',
          '[data-tb-menu="more"]',
        ]) {
          if (!el._selectors.has(sel)) {
            const child = createFakeElement(sel.includes('menu="') ? 'div' : 'button')
            el.children.push(child)
            el._selectors.set(sel, child)
          }
        }
      }
    },
    get innerHTML() {
      return el._innerHTML
    },
  }
  return el
}

function createEnvironment({ withDesktop = true, historyState = { back: null, forward: null } } = {}) {
  const docListeners = new Map()
  const winListeners = new Map()
  const storage = new Map()
  const root = createFakeElement('html')
  const body = createFakeElement('body')
  const observers = []
  let searchInput = null

  const doc = {
    documentElement: root,
    body,
    fullscreenElement: null,
    getElementById(id) {
      return body.children.find((c) => c.id === id) || null
    },
    createElement(tag) {
      return createFakeElement(tag)
    },
    querySelector(sel) {
      if (sel.includes('.search-input')) return searchInput
      return null
    },
    addEventListener(type, fn) {
      if (!docListeners.has(type)) docListeners.set(type, new Set())
      docListeners.get(type).add(fn)
    },
    removeEventListener(type, fn) {
      docListeners.get(type)?.delete(fn)
    },
    dispatch(type, event = {}) {
      for (const fn of docListeners.get(type) || []) fn({ type, ...event })
    },
  }

  let windowStateChangeCb = null
  const calls = {
    theme: [],
    fullscreen: [],
    borderless: [],
    restart: 0,
    reload: 0,
    push: [],
    back: 0,
    forward: 0,
  }

  class FakeMutationObserver {
    constructor(cb) {
      this.cb = cb
      observers.push(this)
    }
    observe() {}
    disconnect() {
      this.disconnected = true
    }
    trigger() {
      this.cb()
    }
  }

  const win = {
    scrollY: 0,
    innerWidth: 1280,
    history: { state: historyState },
    location: {
      reload() {
        calls.reload += 1
      },
    },
    localStorage: {
      getItem(k) {
        return storage.has(k) ? storage.get(k) : null
      },
      setItem(k, v) {
        storage.set(k, String(v))
      },
    },
    MutationObserver: FakeMutationObserver,
    setTimeout,
    clearTimeout,
    addEventListener(type, fn) {
      if (!winListeners.has(type)) winListeners.set(type, new Set())
      winListeners.get(type).add(fn)
    },
    removeEventListener(type, fn) {
      winListeners.get(type)?.delete(fn)
    },
    dispatch(type, event = {}) {
      for (const fn of winListeners.get(type) || []) fn({ type, ...event })
    },
    nassavDesktop: withDesktop
      ? {
          getWindowState: async () => ({ available: true, borderless: false, fullscreen: false }),
          setWindowFullscreen: async (enabled) => {
            calls.fullscreen.push(enabled)
            return { available: true, borderless: false, fullscreen: enabled }
          },
          setWindowBorderless: async (enabled) => {
            calls.borderless.push(enabled)
            return { available: true, borderless: enabled, fullscreen: false }
          },
          setWindowTitleBarTheme: async (theme) => {
            calls.theme.push(theme)
          },
          onWindowStateChanged: (cb) => {
            windowStateChangeCb = cb
            return () => {
              windowStateChangeCb = null
            }
          },
          restartApp: async () => {
            calls.restart += 1
          },
        }
      : undefined,
  }

  let afterEachCb = null
  const router = {
    push(path) {
      calls.push.push(path)
      return Promise.resolve()
    },
    back() {
      calls.back += 1
    },
    forward() {
      calls.forward += 1
    },
    afterEach(cb) {
      afterEachCb = cb
      return () => {
        afterEachCb = null
      }
    },
  }

  return {
    doc,
    win,
    root,
    body,
    router,
    storage,
    calls,
    observers,
    setSearchInput(el) {
      searchInput = el
    },
    emitWindowState(next) {
      windowStateChangeCb?.(next)
    },
    emitAfterEach() {
      afterEachCb?.()
    },
  }
}

test('does nothing in standard web/mobile browser without nassavDesktop', () => {
  const env = createEnvironment({ withDesktop: false })
  const stop = installDesktopTitlebar({ router: env.router, win: env.win, doc: env.doc })
  assert.equal(env.body.children.length, 0)
  assert.equal(env.root.classList.contains('desktop-chrome-active'), false)
  stop()
})

test('mounts desktop titlebar, syncs theme, handles controls, fullscreen hiding, and cleans up', async () => {
  const env = createEnvironment({
    withDesktop: true,
    historyState: { back: '/previous', forward: null },
  })
  const stop = installDesktopTitlebar({ router: env.router, win: env.win, doc: env.doc })

  assert.equal(env.root.classList.contains('desktop-chrome-active'), true)
  const header = env.body.children[0]
  assert.equal(header.id, 'nyxia-desktop-titlebar')
  assert.deepEqual(env.calls.theme, ['dark'])

  // Theme sync on light-mode toggle
  env.body.classList.add('light-mode')
  env.observers[0].trigger()
  assert.deepEqual(env.calls.theme, ['dark', 'light'])

  // Back/forward initial state & clicks
  const backBtn = header.querySelector('[data-tb="back"]')
  const forwardBtn = header.querySelector('[data-tb="forward"]')
  assert.equal(backBtn.disabled, false)
  assert.equal(forwardBtn.disabled, true)
  backBtn.dispatchEvent({ type: 'click' })
  assert.equal(env.calls.back, 1)

  // Logo navigates home
  header.querySelector('[data-tb="home"]').dispatchEvent({ type: 'click' })
  assert.deepEqual(env.calls.push, ['/'])

  // Sidebar toggle persists state
  const sidebarBtn = header.querySelector('[data-tb="sidebar-toggle"]')
  sidebarBtn.dispatchEvent({ type: 'click' })
  assert.equal(env.root.classList.contains('desktop-sidebar-collapsed'), true)
  assert.equal(env.storage.get('nyxia.desktopSidebarCollapsed'), '1')
  assert.equal(sidebarBtn.getAttribute('aria-pressed'), 'true')

  // Search focuses existing input when present
  let focused = false
  let selected = false
  env.setSearchInput({
    focus() {
      focused = true
    },
    select() {
      selected = true
    },
  })
  header.querySelector('[data-tb="search"]').dispatchEvent({ type: 'click' })
  assert.equal(focused, true)
  assert.equal(selected, true)

  // Dropdown menus open and close on Escape
  const navBtn = header.querySelector('[data-tb="nav-menu"]')
  const navMenu = header.querySelector('[data-tb-menu="nav"]')
  navBtn.dispatchEvent({ type: 'click', stopPropagation() {} })
  assert.equal(navMenu.hidden, false)
  assert.equal(navBtn.getAttribute('aria-expanded'), 'true')
  env.doc.dispatch('keydown', { key: 'Escape' })
  assert.equal(navMenu.hidden, true)
  assert.equal(navBtn.getAttribute('aria-expanded'), 'false')

  // More menu action triggers IPC
  const moreMenu = header.querySelector('[data-tb-menu="more"]')
  header.querySelector('[data-tb="more-menu"]').dispatchEvent({ type: 'click', stopPropagation() {} })
  assert.equal(moreMenu.hidden, false)
  moreMenu.dispatchEvent({
    type: 'click',
    target: {
      closest(sel) {
        return sel === '[data-more-action]'
          ? { getAttribute: () => 'fullscreen' }
          : null
      },
    },
  })
  assert.deepEqual(env.calls.fullscreen, [true])

  // Fullscreen & borderless hide chrome
  env.emitWindowState({ available: true, borderless: false, fullscreen: true })
  assert.equal(env.root.classList.contains('desktop-chrome-hidden'), true)
  env.emitWindowState({ available: true, borderless: false, fullscreen: false })
  assert.equal(env.root.classList.contains('desktop-chrome-hidden'), false)

  // Scroll toggles frosted state
  env.win.scrollY = 24
  env.win.dispatch('scroll')
  assert.equal(header.classList.contains('is-scrolled'), true)

  // Teardown cleans DOM & classes
  stop()
  assert.equal(header._removed, true)
  assert.equal(env.root.classList.contains('desktop-chrome-active'), false)
  assert.equal(env.root.classList.contains('desktop-sidebar-collapsed'), false)
})

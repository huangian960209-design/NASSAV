const SIDEBAR_COLLAPSED_KEY = 'nyxia.desktopSidebarCollapsed'

const NAV_MENU_ITEMS = [
  { label: '首頁', path: '/' },
  { label: '全部資源', path: '/resources' },
  { label: 'X 影片', path: '/x' },
  { label: '相簿', path: '/photos' },
  { label: '觀看洞察', path: '/insights' },
  { label: '系統設定', path: '/settings' },
]

function createSvgIcon(paths, viewBox = '0 0 20 20') {
  return `<svg class="w-4 h-4" viewBox="${viewBox}" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths}</svg>`
}

const ICONS = {
  chevronDown: createSvgIcon('<path d="M5.5 7.5L10 12l4.5-4.5" />'),
  sidebar: createSvgIcon('<rect x="3" y="3.5" width="14" height="13" rx="2" /><path d="M8 3.5v13" />'),
  back: createSvgIcon('<path d="M12.5 5L7.5 10l5 5" />'),
  forward: createSvgIcon('<path d="M7.5 5l5 5-5 5" />'),
  search: createSvgIcon('<circle cx="9" cy="9" r="5" /><path d="M13 13l4 4" />'),
  more: createSvgIcon(
    '<circle cx="4.5" cy="10" r="1.25" fill="currentColor" stroke="none" /><circle cx="10" cy="10" r="1.25" fill="currentColor" stroke="none" /><circle cx="15.5" cy="10" r="1.25" fill="currentColor" stroke="none" />'
  ),
}

export function installDesktopTitlebar({ router, win = window, doc = document } = {}) {
  const desktop = win?.nassavDesktop
  if (!desktop || typeof desktop.getWindowState !== 'function') {
    return () => {}
  }

  doc.getElementById?.('nyxia-desktop-titlebar')?.remove?.()

  const root = doc.documentElement
  const body = doc.body
  root.classList.add('desktop-chrome-active')

  let sidebarCollapsed = false
  try {
    sidebarCollapsed = win.localStorage?.getItem(SIDEBAR_COLLAPSED_KEY) === '1'
  } catch {
    sidebarCollapsed = false
  }
  root.classList.toggle('desktop-sidebar-collapsed', sidebarCollapsed)

  const header = doc.createElement('header')
  header.id = 'nyxia-desktop-titlebar'
  header.className = 'desktop-titlebar'
  header.setAttribute('role', 'banner')
  header.innerHTML = `
    <div class="desktop-titlebar-inner">
      <div class="desktop-titlebar-left">
        <button type="button" class="desktop-tb-logo" data-tb="home" title="回到首頁" aria-label="Nyxia 首頁">
          <img src="/brand-mark.png" alt="" width="18" height="18" />
          <span>Nyxia</span>
        </button>
        <button type="button" class="desktop-tb-btn" data-tb="nav-menu" title="快速導覽" aria-label="快速導覽" aria-haspopup="menu" aria-expanded="false">
          ${ICONS.chevronDown}
        </button>
        <span class="desktop-tb-sep" aria-hidden="true"></span>
        <button type="button" class="desktop-tb-btn" data-tb="sidebar-toggle" title="收合側欄" aria-label="收合側欄" aria-pressed="false">
          ${ICONS.sidebar}
        </button>
        <button type="button" class="desktop-tb-btn" data-tb="back" title="上一頁" aria-label="上一頁">
          ${ICONS.back}
        </button>
        <button type="button" class="desktop-tb-btn" data-tb="forward" title="下一頁" aria-label="下一頁">
          ${ICONS.forward}
        </button>
        <button type="button" class="desktop-tb-btn" data-tb="search" title="搜尋資源" aria-label="搜尋資源">
          ${ICONS.search}
        </button>
      </div>
      <div class="desktop-titlebar-drag" aria-hidden="true"></div>
      <div class="desktop-titlebar-right">
        <button type="button" class="desktop-tb-btn" data-tb="more-menu" title="視窗與更多選項" aria-label="視窗與更多選項" aria-haspopup="menu" aria-expanded="false">
          ${ICONS.more}
        </button>
      </div>
    </div>
    <div class="desktop-tb-menu" data-tb-menu="nav" role="menu" hidden></div>
    <div class="desktop-tb-menu" data-tb-menu="more" role="menu" hidden></div>
  `
  body.appendChild(header)

  const homeBtn = header.querySelector('[data-tb="home"]')
  const navMenuBtn = header.querySelector('[data-tb="nav-menu"]')
  const sidebarBtn = header.querySelector('[data-tb="sidebar-toggle"]')
  const backBtn = header.querySelector('[data-tb="back"]')
  const forwardBtn = header.querySelector('[data-tb="forward"]')
  const searchBtn = header.querySelector('[data-tb="search"]')
  const moreMenuBtn = header.querySelector('[data-tb="more-menu"]')
  const navMenuEl = header.querySelector('[data-tb-menu="nav"]')
  const moreMenuEl = header.querySelector('[data-tb-menu="more"]')

  let windowState = { available: true, borderless: false, fullscreen: false }
  let activeMenu = null
  let searchTimer = 0
  let stopped = false

  function syncSidebarButton() {
    if (!sidebarBtn) return
    sidebarBtn.setAttribute('aria-pressed', sidebarCollapsed ? 'true' : 'false')
    const label = sidebarCollapsed ? '展開側欄' : '收合側欄'
    sidebarBtn.setAttribute('title', label)
    sidebarBtn.setAttribute('aria-label', label)
  }

  function syncHistoryButtons() {
    const state = win.history?.state || {}
    if (backBtn) backBtn.disabled = !state.back
    if (forwardBtn) forwardBtn.disabled = !state.forward
  }

  function syncChromeVisibility() {
    const hidden = Boolean(
      windowState.fullscreen || windowState.borderless || doc.fullscreenElement
    )
    root.classList.toggle('desktop-chrome-hidden', hidden)
    if (hidden) closeMenus()
  }

  function syncScrolled() {
    header.classList.toggle('is-scrolled', (win.scrollY || 0) > 8)
  }

  function syncTheme() {
    const theme = body.classList.contains('light-mode') ? 'light' : 'dark'
    void desktop.setWindowTitleBarTheme?.(theme)?.catch?.(() => {})
  }

  function closeMenus() {
    if (navMenuEl) navMenuEl.hidden = true
    if (moreMenuEl) moreMenuEl.hidden = true
    navMenuBtn?.setAttribute('aria-expanded', 'false')
    moreMenuBtn?.setAttribute('aria-expanded', 'false')
    activeMenu = null
  }

  function positionMenu(menuEl, anchorBtn, alignRight) {
    const rect = anchorBtn.getBoundingClientRect?.()
    if (!rect) return
    menuEl.style.top = `${Math.round(rect.bottom + 6)}px`
    if (alignRight) {
      menuEl.style.left = 'auto'
      menuEl.style.right = `${Math.max(8, Math.round((win.innerWidth || 0) - rect.right))}px`
    } else {
      menuEl.style.right = 'auto'
      menuEl.style.left = `${Math.max(8, Math.round(rect.left))}px`
    }
  }

  function renderNavMenu() {
    if (!navMenuEl) return
    navMenuEl.innerHTML = NAV_MENU_ITEMS.map(
      (item) =>
        `<button type="button" class="desktop-tb-menu-item" role="menuitem" data-nav-path="${item.path}"><span>${item.label}</span></button>`
    ).join('')
  }

  function renderMoreMenu() {
    if (!moreMenuEl) return
    const items = [
      {
        action: 'fullscreen',
        label: windowState.fullscreen ? '退出全螢幕' : '切換全螢幕',
      },
      {
        action: 'borderless',
        label: windowState.borderless ? '退出無邊框模式' : '切換無邊框模式',
      },
      { separator: true },
      { action: 'reload', label: '重新整理頁面' },
      { action: 'settings', label: '系統設定' },
    ]
    if (typeof desktop.restartApp === 'function') {
      items.push({ action: 'restart', label: '重新啟動 Nyxia' })
    }
    moreMenuEl.innerHTML = items
      .map((item) =>
        item.separator
          ? '<div class="desktop-tb-menu-sep" role="separator"></div>'
          : `<button type="button" class="desktop-tb-menu-item" role="menuitem" data-more-action="${item.action}"><span>${item.label}</span></button>`
      )
      .join('')
  }

  function toggleMenu(kind) {
    if (activeMenu === kind) {
      closeMenus()
      return
    }
    closeMenus()
    if (kind === 'nav' && navMenuEl && navMenuBtn) {
      renderNavMenu()
      positionMenu(navMenuEl, navMenuBtn, false)
      navMenuEl.hidden = false
      navMenuBtn.setAttribute('aria-expanded', 'true')
      activeMenu = 'nav'
    } else if (kind === 'more' && moreMenuEl && moreMenuBtn) {
      renderMoreMenu()
      positionMenu(moreMenuEl, moreMenuBtn, true)
      moreMenuEl.hidden = false
      moreMenuBtn.setAttribute('aria-expanded', 'true')
      activeMenu = 'more'
    }
  }

  function focusSearchInput() {
    const input = doc.querySelector('main .search-input, main input[type="search"]')
    if (!input) return false
    input.focus?.()
    input.select?.()
    return true
  }

  function handleSearchClick() {
    closeMenus()
    if (focusSearchInput()) return
    void router?.push?.('/resources')
    if (searchTimer) win.clearTimeout?.(searchTimer)
    let attempts = 0
    const poll = () => {
      if (stopped) return
      if (focusSearchInput() || attempts >= 20) return
      attempts += 1
      searchTimer = win.setTimeout?.(poll, 50) || 0
    }
    searchTimer = win.setTimeout?.(poll, 50) || 0
  }

  const onHomeClick = () => {
    closeMenus()
    void router?.push?.('/')
  }
  const onNavMenuBtnClick = (event) => {
    event.stopPropagation?.()
    toggleMenu('nav')
  }
  const onMoreMenuBtnClick = (event) => {
    event.stopPropagation?.()
    toggleMenu('more')
  }
  const onSidebarToggle = () => {
    sidebarCollapsed = !sidebarCollapsed
    root.classList.toggle('desktop-sidebar-collapsed', sidebarCollapsed)
    try {
      win.localStorage?.setItem(SIDEBAR_COLLAPSED_KEY, sidebarCollapsed ? '1' : '0')
    } catch {
      /* Ignore storage errors in restricted contexts. */
    }
    syncSidebarButton()
  }
  const onBackClick = () => {
    closeMenus()
    router?.back?.()
  }
  const onForwardClick = () => {
    closeMenus()
    router?.forward?.()
  }
  const onNavMenuClick = (event) => {
    const target = event.target?.closest?.('[data-nav-path]')
    if (!target) return
    const navPath = target.getAttribute('data-nav-path')
    closeMenus()
    if (navPath) void router?.push?.(navPath)
  }
  const onMoreMenuClick = (event) => {
    const target = event.target?.closest?.('[data-more-action]')
    if (!target) return
    const action = target.getAttribute('data-more-action')
    closeMenus()
    if (action === 'fullscreen') {
      void desktop.setWindowFullscreen?.(!windowState.fullscreen)
    } else if (action === 'borderless') {
      void desktop.setWindowBorderless?.(!windowState.borderless)
    } else if (action === 'reload') {
      win.location?.reload?.()
    } else if (action === 'settings') {
      void router?.push?.('/settings')
    } else if (action === 'restart') {
      void desktop.restartApp?.()
    }
  }
  const onDocumentClick = (event) => {
    if (!activeMenu) return
    if (header.contains?.(event.target)) return
    closeMenus()
  }
  const onKeyDown = (event) => {
    if (event.key === 'Escape' && activeMenu) closeMenus()
  }
  const onPopState = () => {
    syncHistoryButtons()
    closeMenus()
  }

  homeBtn?.addEventListener('click', onHomeClick)
  navMenuBtn?.addEventListener('click', onNavMenuBtnClick)
  moreMenuBtn?.addEventListener('click', onMoreMenuBtnClick)
  sidebarBtn?.addEventListener('click', onSidebarToggle)
  backBtn?.addEventListener('click', onBackClick)
  forwardBtn?.addEventListener('click', onForwardClick)
  searchBtn?.addEventListener('click', handleSearchClick)
  navMenuEl?.addEventListener('click', onNavMenuClick)
  moreMenuEl?.addEventListener('click', onMoreMenuClick)

  doc.addEventListener('click', onDocumentClick)
  doc.addEventListener('keydown', onKeyDown)
  doc.addEventListener('fullscreenchange', syncChromeVisibility)
  win.addEventListener('scroll', syncScrolled, { passive: true })
  win.addEventListener('popstate', onPopState)

  const themeObserver =
    typeof win.MutationObserver === 'function'
      ? new win.MutationObserver(syncTheme)
      : typeof MutationObserver === 'function'
        ? new MutationObserver(syncTheme)
        : null
  themeObserver?.observe(body, { attributes: true, attributeFilter: ['class'] })

  const stopRoute = router?.afterEach?.(() => {
    syncHistoryButtons()
    closeMenus()
  })

  const stopWindowState = desktop.onWindowStateChanged?.((next) => {
    if (!next || stopped) return
    windowState = { ...windowState, ...next }
    syncChromeVisibility()
  })

  void Promise.resolve(desktop.getWindowState())
    .then((initial) => {
      if (!initial || stopped) return
      windowState = { ...windowState, ...initial }
      syncChromeVisibility()
    })
    .catch(() => {})

  syncSidebarButton()
  syncHistoryButtons()
  syncChromeVisibility()
  syncScrolled()
  syncTheme()

  return () => {
    stopped = true
    if (searchTimer) win.clearTimeout?.(searchTimer)
    homeBtn?.removeEventListener('click', onHomeClick)
    navMenuBtn?.removeEventListener('click', onNavMenuBtnClick)
    moreMenuBtn?.removeEventListener('click', onMoreMenuBtnClick)
    sidebarBtn?.removeEventListener('click', onSidebarToggle)
    backBtn?.removeEventListener('click', onBackClick)
    forwardBtn?.removeEventListener('click', onForwardClick)
    searchBtn?.removeEventListener('click', handleSearchClick)
    navMenuEl?.removeEventListener('click', onNavMenuClick)
    moreMenuEl?.removeEventListener('click', onMoreMenuClick)
    doc.removeEventListener('click', onDocumentClick)
    doc.removeEventListener('keydown', onKeyDown)
    doc.removeEventListener('fullscreenchange', syncChromeVisibility)
    win.removeEventListener('scroll', syncScrolled)
    win.removeEventListener('popstate', onPopState)
    themeObserver?.disconnect()
    stopRoute?.()
    stopWindowState?.()
    header.remove()
    root.classList.remove(
      'desktop-chrome-active',
      'desktop-chrome-hidden',
      'desktop-sidebar-collapsed'
    )
  }
}

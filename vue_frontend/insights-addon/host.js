import {
  configureInsightsTransport,
  flushInsights,
  isPrivateViewing,
  setInsightsConfiguration,
  setPrivateViewing,
  trackInsightsVideo,
} from '../src/lib/insights-collector.js'
import { recordLibraryResponse } from '../src/lib/insights-library-events.js'
import { pruneDetachedPlayers } from '../src/lib/player-cleanup.js'
import { releaseTheaterVideo } from '../src/lib/theater-stream-prepare.js'
import { installDesktopTitlebar } from './desktop-titlebar.js'
import { installLiquidGlassButtons } from './liquid-glass-buttons.js'
export { apiTransport, installApiTransport } from '../src/transport/api-transport.js'
export { initializeRemoteAccess } from '../src/transport/remote-connection.js'
export { createTaskSocket } from '../src/transport/task-socket.js'

export function targetFromMediaUrl(value, origin) {
  try {
    const url = new URL(value, origin)
    if (url.origin !== origin) return ''
    const av = url.pathname.match(/^\/nassav\/api\/downloads\/([^/]+)\/stream$/)
    if (av) return decodeURIComponent(av[1])
    const x = url.pathname.match(/^\/nassav\/api\/xvideos\/(\d+)\/stream$/)
    return x ? `x:${x[1]}` : ''
  } catch {
    return ''
  }
}

export function install({ router }) {
  const stopDesktopTitlebar = installDesktopTitlebar({ router })
  const stopLiquidGlassButtons = installLiquidGlassButtons({ router })
  const players = new Map()
  let animation = 0
  let stopped = false
  const frame = () => document.querySelector('iframe[data-nassav-insights]')
  const send = (message) => frame()?.contentWindow?.postMessage(message, location.origin)
  const theme = () => {
    const style = getComputedStyle(document.body)
    const names = [
      '--bg-primary',
      '--bg-secondary',
      '--text-primary',
      '--text-secondary',
      '--text-muted',
      '--accent-primary',
      '--accent-secondary',
      '--accent-tertiary',
      '--accent-danger',
      '--border-color',
      '--glass-bg',
      '--glass-border',
    ]
    send({
      type: 'nassav:insights:theme',
      light: document.body.classList.contains('light-mode'),
      fontFamily: style.fontFamily,
      variables: Object.fromEntries(
        names.map((name) => [name, style.getPropertyValue(name).trim()])
      ),
    })
  }
  const privacy = () => send({ type: 'nassav:insights:privacy', value: isPrivateViewing() })
  configureInsightsTransport(async (payload, keepalive) => {
    const token = document.cookie.match(/(?:^|; )csrftoken=([^;]*)/)
    const response = await fetch('/nassav/api/insights/events', {
      method: 'POST',
      credentials: 'same-origin',
      keepalive,
      headers: {
        'Content-Type': 'application/json',
        'X-CSRFToken': token ? decodeURIComponent(token[1]) : '',
      },
      body: JSON.stringify(payload),
    })
    if (!response.ok) throw { httpStatus: response.status }
  })
  async function refresh() {
    try {
      const response = await fetch('/nassav/api/insights/settings', {
        credentials: 'same-origin',
        cache: 'no-store',
      })
      if (!response.ok) throw new Error('insights unavailable')
      const envelope = await response.json()
      if (!stopped) setInsightsConfiguration(envelope.data)
    } catch {
      if (!stopped) setInsightsConfiguration({ enabled: false, generation: -1 })
    }
  }
  function bind(video) {
    if (!video.isConnected) return
    const current = players.get(video)
    // The packaged progress composable labels actual players, excluding card hover previews.
    const target =
      video.dataset.nassavInsightsTarget ||
      (video.controls || ['/wall', '/playback-wall'].includes(router.currentRoute.value.path)
        ? targetFromMediaUrl(video.currentSrc || video.src, location.origin)
        : '')
    if (current?.target === target) return
    current?.stop()
    players.delete(video)
    if (target) {
      const stopInsights = trackInsightsVideo(video, target)
      let stopSubtitles = () => {}
      const tracker = {
        target,
        theater: Boolean(video.closest('.theater-video-host, .theater-video-stage')),
        stop: () => {
          stopInsights()
          stopSubtitles()
        },
      }
      players.set(video, tracker)
      void import('./subtitles.js')
        .then(({ mountSubtitles }) => {
          if (video.isConnected && players.get(video) === tracker)
            if (!['/wall', '/playback-wall'].includes(router.currentRoute.value.path))
              stopSubtitles = mountSubtitles(video, target)
        })
        .catch(() => {})
    }
  }
  function scan() {
    animation = 0
    let navigationChanged = false
    pruneDetachedPlayers(players, releaseTheaterVideo)
    document.querySelectorAll('video').forEach(bind)
    for (const source of document.querySelectorAll(
      'a.nav-item[href="/recommendations"], a.mobile-nav-item[href="/recommendations"]'
    )) {
      if (source.parentElement.querySelector('[data-insights-navigation]')) continue
      const link = source.cloneNode(true)
      link.href = '/insights'
      link.dataset.insightsNavigation = 'true'
      link.classList.remove('active', 'router-link-active', 'router-link-exact-active')
      link.removeAttribute('aria-current')
      link.innerHTML =
        '<svg class="nav-icon w-5 h-5" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><path d="M3 17V9m7 8V3m7 14v-6" /></svg><span>觀看洞察</span>'
      link.addEventListener('click', (event) => {
        event.preventDefault()
        void router.push('/insights')
      })
      source.after(link)
      navigationChanged = true
    }
    document.querySelectorAll('[data-insights-navigation]').forEach((link) => {
      const active = router.currentRoute.value.path === '/insights'
      if (link.classList.contains('active') !== active) {
        link.classList.toggle('active', active)
        navigationChanged = true
      }
      if (active) link.setAttribute('aria-current', 'page')
      else if (link.hasAttribute('aria-current')) link.removeAttribute('aria-current')
    })
    if (navigationChanged) document.dispatchEvent(new Event('nassav:insights:navigation-changed'))
  }
  function schedule() {
    // Cleanup must not wait for animation frames in a hidden/minimized window.
    pruneDetachedPlayers(players, releaseTheaterVideo)
    if (!animation) animation = requestAnimationFrame(scan)
  }
  function playing(event) {
    if (event.target instanceof HTMLVideoElement) bind(event.target)
  }
  function checkpoint() {
    window.dispatchEvent(new Event('nassav:insights-flush'))
    void flushInsights(true)
  }
  function message(event) {
    if (event.origin !== location.origin || event.source !== frame()?.contentWindow) return
    if (event.data?.type === 'nassav:insights:ready') {
      privacy()
      theme()
    }
    if (
      event.data?.type === 'nassav:insights:privacy' &&
      typeof event.data.value === 'boolean' &&
      event.data.value !== isPrivateViewing()
    )
      setPrivateViewing(event.data.value)
  }
  function library(event) {
    try {
      recordLibraryResponse(event.detail.config, event.detail.result)
    } catch {
      /* Recording must not affect original actions. */
    }
  }
  const observer = new MutationObserver(schedule)
  observer.observe(document.body, {
    subtree: true,
    childList: true,
    attributes: true,
    attributeFilter: ['src', 'data-nassav-insights-target'],
  })
  const themeObserver = new MutationObserver(theme)
  themeObserver.observe(document.body, { attributes: true, attributeFilter: ['class'] })
  const stopRoute = router.afterEach(() => {
    schedule()
    void refresh()
  })
  document.addEventListener('playing', playing, true)
  window.addEventListener('message', message)
  window.addEventListener('nassav:insights:api', library)
  window.addEventListener('nassav:insights-privacy', privacy)
  window.addEventListener('pagehide', checkpoint)
  const timer = setInterval(() => {
    checkpoint()
    void refresh()
  }, 15000)
  void refresh()
  scan()
  return () => {
    stopped = true
    stopLiquidGlassButtons()
    stopDesktopTitlebar()
    clearInterval(timer)
    cancelAnimationFrame(animation)
    observer.disconnect()
    themeObserver.disconnect()
    stopRoute()
    for (const tracker of players.values()) tracker.stop()
    document.removeEventListener('playing', playing, true)
    window.removeEventListener('message', message)
    window.removeEventListener('nassav:insights:api', library)
    window.removeEventListener('nassav:insights-privacy', privacy)
    window.removeEventListener('pagehide', checkpoint)
  }
}

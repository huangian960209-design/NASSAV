import { onBeforeUnmount, watch } from 'vue'
import { insightsApi } from '../api/index.js'
import {
  configureInsightsTransport,
  flushInsights,
  setInsightsConfiguration,
  setPrivateViewing,
} from '../lib/insights-collector.js'

export function useInsightsConnection(sessionStore) {
  let timer = null
  let revision = 0
  async function refresh() {
    const requestRevision = revision
    try {
      const result = await insightsApi.settings()
      if (requestRevision === revision) setInsightsConfiguration(result.data)
    } catch {
      if (requestRevision === revision) setInsightsConfiguration({ enabled: false, generation: -1 })
    }
  }
  configureInsightsTransport(async (payload, keepalive) => {
    if (!keepalive) return insightsApi.events(payload)
    const token = document.cookie.match(/(?:^|; )csrftoken=([^;]*)/)
    const response = await fetch('/nassav/api/insights/events', {
      method: 'POST',
      credentials: 'same-origin',
      keepalive: true,
      headers: {
        'Content-Type': 'application/json',
        'X-CSRFToken': token ? decodeURIComponent(token[1]) : '',
      },
      body: JSON.stringify(payload),
    })
    if (!response.ok) throw { httpStatus: response.status }
  })
  function hide() {
    window.dispatchEvent(new Event('nassav:insights-flush'))
    void flushInsights(true)
  }
  function visibility() {
    if (document.visibilityState === 'hidden') hide()
  }
  window.addEventListener('pagehide', hide)
  document.addEventListener('visibilitychange', visibility)
  watch(
    () => sessionStore.status,
    (status) => {
      revision += 1
      clearInterval(timer)
      setInsightsConfiguration({ enabled: false, generation: -1 })
      if (status === 'authenticated') {
        void refresh()
        let ticks = 0
        timer = setInterval(() => {
          void flushInsights()
          if (++ticks % 4 === 0) void refresh()
        }, 15000)
      } else {
        setPrivateViewing(false)
      }
    },
    { immediate: true }
  )
  onBeforeUnmount(() => {
    clearInterval(timer)
    hide()
    window.removeEventListener('pagehide', hide)
    document.removeEventListener('visibilitychange', visibility)
  })
}

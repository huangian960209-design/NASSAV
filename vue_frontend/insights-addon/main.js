import { createApp, h, onMounted, onBeforeUnmount } from 'vue'
import { createPinia } from 'pinia'
import { createMemoryHistory, createRouter } from 'vue-router'
import InsightsView from '../src/views/InsightsView.vue'
import Toast from '../src/components/Toast.vue'
import { useSessionStore } from '../src/stores/session.js'
import { useInsightsConnection } from '../src/composables/useInsightsConnection.js'
import { isPrivateViewing, setPrivateViewing } from '../src/lib/insights-collector.js'
import '../src/styles/main.css'
import '../src/styles/liquid-glass-toggle.css'
import { installLiquidGlassButtons } from './liquid-glass-buttons.js'
import { api } from '../src/api/index.js'
import { initializeRemoteAccess } from '../src/transport/remote-connection.js'

async function bootstrap() {
  await initializeRemoteAccess(api)

  const embedded = window.parent !== window
  const app = createApp({
    setup() {
      const session = useSessionStore()
      useInsightsConnection(session)
      function notifyPrivacy() {
        if (embedded)
          window.parent.postMessage(
            { type: 'nassav:insights:privacy', value: isPrivateViewing() },
            location.origin
          )
      }
      function synchronize(event) {
        if (!embedded || event.origin !== location.origin || event.source !== window.parent) return
        if (
          event.data?.type === 'nassav:insights:privacy' &&
          typeof event.data.value === 'boolean' &&
          event.data.value !== isPrivateViewing()
        )
          setPrivateViewing(event.data.value)
        if (event.data?.type === 'nassav:insights:theme') {
          document.body.classList.toggle('light-mode', event.data.light === true)
          document.body.classList.toggle('dark-mode', event.data.light !== true)
          for (const [name, value] of Object.entries(event.data.variables || {})) {
            if (
              /^--(?:bg|text|accent|border|glass)-[a-z-]+$/.test(name) &&
              typeof value === 'string'
            )
              document.documentElement.style.setProperty(name, value)
          }
          if (typeof event.data.fontFamily === 'string')
            document.body.style.fontFamily = event.data.fontFamily
        }
      }
      let stopLiquidGlass = () => {}
      onMounted(() => {
        window.addEventListener('message', synchronize)
        window.addEventListener('nassav:insights-privacy', notifyPrivacy)
        void session.initialize()
        document.body.style.background = 'transparent'
        document.documentElement.style.background = 'transparent'
        stopLiquidGlass = installLiquidGlassButtons({ showToggle: false })
        if (embedded) window.parent.postMessage({ type: 'nassav:insights:ready' }, location.origin)
      })
      onBeforeUnmount(() => {
        stopLiquidGlass()
        window.removeEventListener('message', synchronize)
        window.removeEventListener('nassav:insights-privacy', notifyPrivacy)
      })
      return () => [
        h('div', { style: { padding: '1.5rem', maxWidth: '1600px', margin: '0 auto' } }, [
          h(InsightsView),
        ]),
        h(Toast),
      ]
    },
  })
  app.use(createPinia())
  app.use(
    createRouter({
      history: createMemoryHistory(),
      routes: [{ path: '/:pathMatch(.*)*', component: InsightsView }],
    })
  )
  app.mount('#app')
}
void bootstrap()

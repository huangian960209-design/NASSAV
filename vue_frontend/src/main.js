import { createApp } from 'vue'
import { createPinia } from 'pinia'
import App from './App.vue'
import router from './router'
import './styles/main.css'
import './styles/sidebar-overflow.css'
import './styles/subtitles.css'
import './styles/subtitle-center.css'
import './styles/extension-download.css'
import './styles/storage-locations.css'
import './styles/x-video-detail.css'
import { initTabletLayout } from './lib/tablet-layout'
import { installTouchFeedback } from './lib/touch-feedback'
import { api } from './api/index.js'
import { initializeRemoteAccess } from './transport/remote-connection.js'

initTabletLayout()
installTouchFeedback()

const app = createApp(App)

void initializeRemoteAccess(api).then(() => {
  app.use(createPinia())
  app.use(router)
  app.mount('#app')
})

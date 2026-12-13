import { createApp } from 'vue'
import RemoteSettingsPanel from '../src/components/settings/RemoteSettingsPanel.vue'
import '../src/styles/main.css'
import '../src/styles/remote-settings.css'
import '../src/styles/liquid-glass-toggle.css'
import { installLiquidGlassButtons } from './liquid-glass-buttons.js'

createApp(RemoteSettingsPanel).mount('#app')
installLiquidGlassButtons({ showToggle: false })

import { createApp } from 'vue'
import RemoteAccess from '../src/components/RemoteAccess.vue'
import '../src/styles/main.css'
import '../src/styles/liquid-glass-toggle.css'
import { installLiquidGlassButtons } from './liquid-glass-buttons.js'

createApp(RemoteAccess).mount('#app')
installLiquidGlassButtons({ showToggle: false })

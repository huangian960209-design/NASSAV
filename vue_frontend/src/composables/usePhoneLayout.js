import { onMounted, onUnmounted, ref, watch } from 'vue'
import { isPhoneLayout, tabletLayoutMode } from '../lib/tablet-layout.js'

/** 窄螢幕或平板正套用手機版。跟著視窗寬度與版面切換更新。 */
export function usePhoneLayout() {
  const phoneLayout = ref(isPhoneLayout())

  function syncPhoneLayout() {
    phoneLayout.value = isPhoneLayout()
  }

  /** @type {MediaQueryList | null} */
  let media = null

  watch(tabletLayoutMode, syncPhoneLayout)

  onMounted(() => {
    media = window.matchMedia('(max-width: 767px)')
    media.addEventListener('change', syncPhoneLayout)
    syncPhoneLayout()
  })

  onUnmounted(() => {
    media?.removeEventListener('change', syncPhoneLayout)
  })

  return phoneLayout
}

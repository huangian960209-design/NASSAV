import { defineStore } from 'pinia'
import { ref } from 'vue'
import {
  loadDesktopWindowPreferences,
  saveDesktopWindowPreferences,
} from '../lib/desktop-window-preferences.js'
import {
  isNassavDesktop,
  setDesktopWindowBorderless,
  setDesktopWindowFullscreen,
  subscribeDesktopWindowState,
} from '../lib/desktop-window.js'

export const useDesktopWindowStore = defineStore('desktopWindow', () => {
  const available = ref(isNassavDesktop())
  const borderless = ref(false)
  const fullscreen = ref(false)
  const busy = ref(false)
  const initialized = ref(false)

  /** @type {(() => void) | null} */
  let unsubscribe = null

  function persistPreferences() {
    saveDesktopWindowPreferences({
      borderless: borderless.value,
      fullscreen: fullscreen.value,
    })
  }

  function syncFromHost(state) {
    if (!state?.available) return
    borderless.value = Boolean(state.borderless)
    fullscreen.value = Boolean(state.fullscreen)
    persistPreferences()
  }

  async function initialize() {
    if (!available.value || initialized.value) return
    const prefs = loadDesktopWindowPreferences()
    borderless.value = prefs.borderless
    fullscreen.value = prefs.fullscreen
    busy.value = true
    try {
      await setDesktopWindowBorderless(borderless.value)
      await setDesktopWindowFullscreen(fullscreen.value)
    } finally {
      busy.value = false
    }
    unsubscribe?.()
    unsubscribe = subscribeDesktopWindowState(syncFromHost)
    initialized.value = true
  }

  function teardown() {
    unsubscribe?.()
    unsubscribe = null
    initialized.value = false
  }

  async function setBorderless(enabled) {
    if (!available.value || busy.value) return
    const next = Boolean(enabled)
    if (next === borderless.value) return
    borderless.value = next
    persistPreferences()
    busy.value = true
    try {
      syncFromHost(await setDesktopWindowBorderless(next))
    } finally {
      busy.value = false
    }
  }

  async function setFullscreen(enabled) {
    if (!available.value || busy.value) return
    const next = Boolean(enabled)
    if (next === fullscreen.value) return
    fullscreen.value = next
    persistPreferences()
    busy.value = true
    try {
      syncFromHost(await setDesktopWindowFullscreen(next))
    } finally {
      busy.value = false
    }
  }

  return {
    available,
    borderless,
    fullscreen,
    busy,
    initialized,
    initialize,
    teardown,
    setBorderless,
    setFullscreen,
  }
})

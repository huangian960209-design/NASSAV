import { defineStore } from 'pinia'
import { ref } from 'vue'
import { authApi, onUnauthorized } from '../api/index.js'

export const useSessionStore = defineStore('session', () => {
  const status = ref('checking')
  const username = ref(null)
  const setupRequired = ref(false)
  const profiles = ref([])
  let unsubscribe = null

  function setProfiles(list) {
    if (Array.isArray(list)) {
      profiles.value = list
    }
  }

  function expire(needsSetup = false) {
    status.value = 'anonymous'
    username.value = null
    setupRequired.value = Boolean(needsSetup)
  }

  function attachUnauthorizedHandler() {
    if (!unsubscribe) unsubscribe = onUnauthorized(() => expire(false))
  }

  async function initialize() {
    attachUnauthorizedHandler()
    try {
      const response = await authApi.getSession()
      setProfiles(response.data.profiles)
      if (response.data.authenticated) {
        status.value = 'authenticated'
        username.value = response.data.username
        setupRequired.value = false
      } else {
        expire(response.data.setup_required)
      }
    } catch {
      expire(false)
    }
  }

  async function recheck() {
    attachUnauthorizedHandler()
    try {
      const response = await authApi.getSession()
      setProfiles(response.data.profiles)
      if (!response.data.authenticated) {
        expire(response.data.setup_required)
        return false
      }
      username.value = response.data.username
      status.value = 'authenticated'
      setupRequired.value = false
      return true
    } catch (error) {
      // A rejected WebSocket handshake has no readable HTTP status in browsers.
      // Keep the session during network outages; the API reports real 401s.
      if (error?.httpStatus === 401) expire(false)
      return status.value === 'authenticated'
    }
  }

  async function setupAccount(name, password, avatarColor = 'coral') {
    const response = await authApi.setup(name, password, avatarColor)
    setProfiles(response.data.profiles)
    username.value = response.data.username
    status.value = 'authenticated'
    setupRequired.value = false
  }

  async function signIn(name, password) {
    const response = await authApi.login(name, password)
    setProfiles(response.data.profiles)
    username.value = response.data.username
    status.value = 'authenticated'
    setupRequired.value = false
  }

  async function signOut() {
    const response = await authApi.logout()
    setProfiles(response?.data?.profiles)
    expire(response?.data?.setup_required)
  }

  return {
    status,
    username,
    setupRequired,
    profiles,
    setProfiles,
    initialize,
    recheck,
    setupAccount,
    signIn,
    signOut,
    expire,
  }
})

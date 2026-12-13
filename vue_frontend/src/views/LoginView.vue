<script setup>
import { h } from 'vue'
import { ref } from 'vue'
import { useSessionStore } from '../stores/session'
import { authApi } from '../api/index.js'
import { createAuthSetupView } from '../../insights-addon/auth-setup.js'

const sessionStore = useSessionStore()

const renderView = createAuthSetupView({
  h,
  ref,
  useSessionStore: () => sessionStore,
  authApi,
  logoUrl: '/brand-mark.png',
  isSetupRequired: () => sessionStore.setupRequired,
  markSetupComplete: () => {
    sessionStore.setupRequired = false
  },
  getProfilesState: () => sessionStore.profiles,
  setProfilesState: (list) => {
    sessionStore.setProfiles(list)
  },
})()
</script>

<template>
  <component :is="renderView" />
</template>

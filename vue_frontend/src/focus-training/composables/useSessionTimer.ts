import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import { FocusTimerEngine } from '../services/focusTimerEngine'
import { useFocusTrainingStore } from '../stores/focusTraining'

export function useSessionTimer() {
  const store = useFocusTrainingStore()
  const elapsedSeconds = ref(0)
  let engine: FocusTimerEngine | null = null
  let updateHandle: number | null = null

  const displayedElapsedSeconds = computed(() => {
    const session = store.activeSession
    if (!session || session.mode !== 'distorted') return elapsedSeconds.value
    return elapsedSeconds.value * (session.perceivedRate ?? 0.5)
  })

  function stopUpdates(): void {
    if (updateHandle !== null) {
      window.clearInterval(updateHandle)
      updateHandle = null
    }
  }

  function updateElapsed(): void {
    const session = store.activeSession
    if (!session || !engine) return
    elapsedSeconds.value = engine.elapsedSeconds()
    if (session.mode !== 'estimation' && engine.hasReached(session.targetDuration)) {
      const actual = engine.elapsedSeconds()
      stopUpdates()
      store.completeSession(actual)
    }
  }

  function startUpdates(): void {
    stopUpdates()
    const session = store.activeSession
    if (!session) {
      engine = null
      elapsedSeconds.value = 0
      return
    }
    engine = new FocusTimerEngine(session.startTime)
    updateElapsed()
    updateHandle = window.setInterval(updateElapsed, 500)
  }

  function finishEstimation(): void {
    const session = store.activeSession
    if (!session || !engine) return
    const actual = engine.elapsedSeconds()
    stopUpdates()
    store.completeSession(actual, session.targetDuration)
  }

  function finishEarly(): void {
    const session = store.activeSession
    if (!session) return
    const actual = engine
      ? engine.elapsedSeconds()
      : Math.max(0, (Date.now() - session.startTime) / 1000)
    const subjective =
      session.mode === 'distorted'
        ? engine
          ? engine.displayedElapsedSeconds(session.perceivedRate ?? 0.5)
          : actual * (session.perceivedRate ?? 0.5)
        : undefined
    stopUpdates()
    store.completeSession(actual, subjective)
  }

  function cancel(): void {
    stopUpdates()
    store.cancelSession()
  }

  function handleVisibilityChange(): void {
    if (!store.activeSession) return
    if (document.visibilityState === 'hidden') store.recordInterruption()
    updateElapsed()
  }

  watch(() => store.activeSession?.id, startUpdates)

  onMounted(() => {
    document.addEventListener('visibilitychange', handleVisibilityChange)
    window.addEventListener('pageshow', updateElapsed)
    startUpdates()
  })

  onUnmounted(() => {
    stopUpdates()
    document.removeEventListener('visibilitychange', handleVisibilityChange)
    window.removeEventListener('pageshow', updateElapsed)
  })

  return {
    elapsedSeconds,
    displayedElapsedSeconds,
    finishEstimation,
    finishEarly,
    cancel,
    updateElapsed,
  }
}

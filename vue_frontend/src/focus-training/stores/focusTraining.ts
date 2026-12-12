import { computed, reactive, ref, watch } from 'vue'
import { defineStore } from 'pinia'
import { calculatePerceptionRatio, calculateSummary } from '../services/perceptionCalculator'
import { randomDurationSeconds, randomPerceivedRate } from '../services/focusTimerEngine'
import {
  loadFocusTrainingHistory,
  loadFocusTrainingSettings,
  saveFocusTrainingHistory,
  saveFocusTrainingSettings,
} from '../storage/focusTrainingStorage'
import type {
  FocusTrainingMode,
  FocusTrainingSession,
  FocusTrainingSettings,
} from '../types/focusTraining'

function createSessionId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID()
  }
  return `focus-${Date.now()}-${Math.random().toString(16).slice(2)}`
}

function startOfToday(): number {
  const date = new Date()
  date.setHours(0, 0, 0, 0)
  return date.getTime()
}

export const useFocusTrainingStore = defineStore('focusTraining', () => {
  const settings = reactive<FocusTrainingSettings>(loadFocusTrainingSettings())
  const history = ref<FocusTrainingSession[]>(loadFocusTrainingHistory())
  const activeSession = ref<FocusTrainingSession | null>(null)
  const latestResult = ref<FocusTrainingSession | null>(null)
  const miniWindowVisible = ref(false)

  const todaySummary = computed(() => calculateSummary(history.value, startOfToday()))
  const allTimeSummary = computed(() => calculateSummary(history.value))

  watch(
    settings,
    (value) => saveFocusTrainingSettings({ ...value }),
    { deep: true }
  )
  watch(history, (value) => saveFocusTrainingHistory(value), { deep: true })

  function updateSettings(patch: Partial<FocusTrainingSettings>): void {
    Object.assign(settings, patch)
  }

  function startSession(mode: FocusTrainingMode = settings.mode): FocusTrainingSession {
    const targetDuration =
      mode === 'random'
        ? randomDurationSeconds(settings.randomMinimumMinutes, settings.randomMaximumMinutes)
        : Math.round(settings.durationMinutes * 60)
    const session: FocusTrainingSession = {
      id: createSessionId(),
      startTime: Date.now(),
      targetDuration,
      mode,
      perceivedRate:
        mode === 'distorted'
          ? settings.randomPerceivedRate
            ? randomPerceivedRate(settings.perceivedRate, settings.perceivedRateJitter)
            : settings.perceivedRate
          : undefined,
      difficulty: 1,
      interruptions: 0,
      timePeekCount: 0,
      completed: false,
      status: 'active',
    }
    latestResult.value = null
    activeSession.value = session
    miniWindowVisible.value = true
    return session
  }

  function completeSession(
    actualDuration: number,
    subjectiveEstimate?: number
  ): FocusTrainingSession | null {
    const session = activeSession.value
    if (!session || session.completed) return null
    const safeActualDuration = Math.max(0, actualDuration)
    const ratio =
      subjectiveEstimate === undefined
        ? undefined
        : calculatePerceptionRatio(subjectiveEstimate, safeActualDuration)
    const completed: FocusTrainingSession = {
      ...session,
      endTime: session.startTime + safeActualDuration * 1000,
      actualDuration: safeActualDuration,
      subjectiveEstimate,
      perceptionRatio: ratio,
      completed: true,
      status: 'completed',
    }
    history.value = [completed, ...history.value]
    latestResult.value = completed
    activeSession.value = null
    return completed
  }

  function endSessionEarly(): FocusTrainingSession | null {
    const session = activeSession.value
    if (!session) return null
    const actual = Math.max(0, (Date.now() - session.startTime) / 1000)
    const subjective =
      session.mode === 'distorted' ? actual * (session.perceivedRate ?? 0.5) : undefined
    return completeSession(actual, subjective)
  }

  function cancelSession(): void {
    activeSession.value = null
    miniWindowVisible.value = false
  }

  function recordInterruption(): void {
    if (activeSession.value) activeSession.value.interruptions += 1
  }

  function recordTimePeek(): void {
    if (!activeSession.value) return
    activeSession.value.timePeekCount += 1
    activeSession.value.interruptions += 1
  }

  function dismissResult(): void {
    latestResult.value = null
    miniWindowVisible.value = false
  }

  return {
    settings,
    history,
    activeSession,
    latestResult,
    miniWindowVisible,
    todaySummary,
    allTimeSummary,
    updateSettings,
    startSession,
    completeSession,
    endSessionEarly,
    cancelSession,
    recordInterruption,
    recordTimePeek,
    dismissResult,
  }
})

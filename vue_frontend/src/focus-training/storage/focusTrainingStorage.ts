import {
  DEFAULT_FOCUS_TRAINING_SETTINGS,
  type FocusTrainingMode,
  type FocusTrainingSession,
  type FocusTrainingSettings,
} from '../types/focusTraining'

export const FOCUS_TRAINING_HISTORY_KEY = 'nassav.focus-training.history.v1'
export const FOCUS_TRAINING_SETTINGS_KEY = 'nassav.focus-training.settings.v1'

const modes: readonly FocusTrainingMode[] = ['hidden', 'distorted', 'estimation', 'random']

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

function isMode(value: unknown): value is FocusTrainingMode {
  return typeof value === 'string' && modes.includes(value as FocusTrainingMode)
}

function finiteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value)
}

function parseSession(value: unknown): FocusTrainingSession | null {
  if (
    !isRecord(value) ||
    typeof value.id !== 'string' ||
    !finiteNumber(value.startTime) ||
    !finiteNumber(value.targetDuration) ||
    !isMode(value.mode) ||
    !finiteNumber(value.difficulty) ||
    !finiteNumber(value.interruptions) ||
    !finiteNumber(value.timePeekCount) ||
    typeof value.completed !== 'boolean'
  ) {
    return null
  }

  const status =
    value.status === 'active' || value.status === 'completed' || value.status === 'cancelled'
      ? value.status
      : value.completed
        ? 'completed'
        : 'cancelled'

  return {
    id: value.id,
    startTime: value.startTime,
    endTime: finiteNumber(value.endTime) ? value.endTime : undefined,
    targetDuration: value.targetDuration,
    actualDuration: finiteNumber(value.actualDuration) ? value.actualDuration : undefined,
    subjectiveEstimate: finiteNumber(value.subjectiveEstimate)
      ? value.subjectiveEstimate
      : undefined,
    mode: value.mode,
    perceivedRate: finiteNumber(value.perceivedRate) ? value.perceivedRate : undefined,
    difficulty: value.difficulty,
    interruptions: value.interruptions,
    timePeekCount: value.timePeekCount,
    perceptionRatio: finiteNumber(value.perceptionRatio) ? value.perceptionRatio : undefined,
    completed: value.completed,
    status,
  }
}

export function loadFocusTrainingHistory(storage: Storage = localStorage): FocusTrainingSession[] {
  try {
    const raw = storage.getItem(FOCUS_TRAINING_HISTORY_KEY)
    if (!raw) return []
    const parsed: unknown = JSON.parse(raw)
    if (!Array.isArray(parsed)) return []
    return parsed.map(parseSession).filter((session): session is FocusTrainingSession => Boolean(session))
  } catch {
    return []
  }
}

export function saveFocusTrainingHistory(
  sessions: readonly FocusTrainingSession[],
  storage: Storage = localStorage
): void {
  storage.setItem(FOCUS_TRAINING_HISTORY_KEY, JSON.stringify(sessions.slice(0, 500)))
}

export function loadFocusTrainingSettings(
  storage: Storage = localStorage
): FocusTrainingSettings {
  try {
    const raw = storage.getItem(FOCUS_TRAINING_SETTINGS_KEY)
    if (!raw) return { ...DEFAULT_FOCUS_TRAINING_SETTINGS }
    const value: unknown = JSON.parse(raw)
    if (!isRecord(value)) return { ...DEFAULT_FOCUS_TRAINING_SETTINGS }
    return {
      durationMinutes: finiteNumber(value.durationMinutes)
        ? Math.min(180, Math.max(1, value.durationMinutes))
        : DEFAULT_FOCUS_TRAINING_SETTINGS.durationMinutes,
      mode: isMode(value.mode) ? value.mode : DEFAULT_FOCUS_TRAINING_SETTINGS.mode,
      perceivedRate: finiteNumber(value.perceivedRate)
        ? Math.min(1, Math.max(0.25, value.perceivedRate))
        : DEFAULT_FOCUS_TRAINING_SETTINGS.perceivedRate,
      randomPerceivedRate:
        typeof value.randomPerceivedRate === 'boolean'
          ? value.randomPerceivedRate
          : DEFAULT_FOCUS_TRAINING_SETTINGS.randomPerceivedRate,
      perceivedRateJitter: finiteNumber(value.perceivedRateJitter)
        ? Math.min(0.35, Math.max(0.05, value.perceivedRateJitter))
        : DEFAULT_FOCUS_TRAINING_SETTINGS.perceivedRateJitter,
      randomMinimumMinutes: finiteNumber(value.randomMinimumMinutes)
        ? Math.min(180, Math.max(1, value.randomMinimumMinutes))
        : DEFAULT_FOCUS_TRAINING_SETTINGS.randomMinimumMinutes,
      randomMaximumMinutes: finiteNumber(value.randomMaximumMinutes)
        ? Math.min(180, Math.max(1, value.randomMaximumMinutes))
        : DEFAULT_FOCUS_TRAINING_SETTINGS.randomMaximumMinutes,
      delayedFeedback:
        typeof value.delayedFeedback === 'boolean'
          ? value.delayedFeedback
          : DEFAULT_FOCUS_TRAINING_SETTINGS.delayedFeedback,
      deepFocus:
        typeof value.deepFocus === 'boolean'
          ? value.deepFocus
          : DEFAULT_FOCUS_TRAINING_SETTINGS.deepFocus,
      compactWindow:
        typeof value.compactWindow === 'boolean'
          ? value.compactWindow
          : DEFAULT_FOCUS_TRAINING_SETTINGS.compactWindow,
    }
  } catch {
    return { ...DEFAULT_FOCUS_TRAINING_SETTINGS }
  }
}

export function saveFocusTrainingSettings(
  settings: FocusTrainingSettings,
  storage: Storage = localStorage
): void {
  storage.setItem(FOCUS_TRAINING_SETTINGS_KEY, JSON.stringify(settings))
}

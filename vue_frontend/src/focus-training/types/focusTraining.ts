export type FocusTrainingMode = 'hidden' | 'distorted' | 'estimation' | 'random'

export type FocusTrainingStatus = 'active' | 'completed' | 'cancelled'

export interface FocusTrainingSession {
  id: string
  startTime: number
  endTime?: number
  targetDuration: number
  actualDuration?: number
  subjectiveEstimate?: number
  mode: FocusTrainingMode
  perceivedRate?: number
  difficulty: number
  interruptions: number
  timePeekCount: number
  perceptionRatio?: number
  completed: boolean
  status: FocusTrainingStatus
}

export interface FocusTrainingSettings {
  durationMinutes: number
  mode: FocusTrainingMode
  perceivedRate: number
  /** When true, session uses a random rate within ± perceivedRateJitter of perceivedRate. */
  randomPerceivedRate: boolean
  perceivedRateJitter: number
  randomMinimumMinutes: number
  randomMaximumMinutes: number
  delayedFeedback: boolean
  deepFocus: boolean
  compactWindow: boolean
}

export interface FocusTrainingSummary {
  sessionCount: number
  totalDuration: number
  averagePerceptionError: number | null
  averagePerceptionRatio: number | null
}

export const DEFAULT_FOCUS_TRAINING_SETTINGS: FocusTrainingSettings = {
  durationMinutes: 10,
  mode: 'hidden',
  perceivedRate: 0.5,
  randomPerceivedRate: false,
  perceivedRateJitter: 0.15,
  randomMinimumMinutes: 8,
  randomMaximumMinutes: 20,
  delayedFeedback: true,
  deepFocus: false,
  compactWindow: false,
}

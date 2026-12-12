import type { FocusTrainingSession, FocusTrainingSummary } from '../types/focusTraining'

export function calculatePerceptionRatio(
  subjectiveEstimateSeconds: number,
  actualDurationSeconds: number
): number | undefined {
  if (
    !Number.isFinite(subjectiveEstimateSeconds) ||
    !Number.isFinite(actualDurationSeconds) ||
    subjectiveEstimateSeconds < 0 ||
    actualDurationSeconds <= 0
  ) {
    return undefined
  }
  return subjectiveEstimateSeconds / actualDurationSeconds
}

export function calculateDifferenceSeconds(
  subjectiveEstimateSeconds: number,
  actualDurationSeconds: number
): number {
  return actualDurationSeconds - subjectiveEstimateSeconds
}

export function calculateSummary(
  sessions: readonly FocusTrainingSession[],
  fromTimestamp?: number
): FocusTrainingSummary {
  const completed = sessions.filter(
    (session) =>
      session.completed &&
      session.actualDuration !== undefined &&
      (fromTimestamp === undefined || session.startTime >= fromTimestamp)
  )
  const ratios = completed
    .map((session) => session.perceptionRatio)
    .filter((ratio): ratio is number => ratio !== undefined && Number.isFinite(ratio))
  const errors = completed
    .filter(
      (
        session
      ): session is FocusTrainingSession & {
        actualDuration: number
        subjectiveEstimate: number
      } => session.actualDuration !== undefined && session.subjectiveEstimate !== undefined
    )
    .map((session) => Math.abs(session.actualDuration - session.subjectiveEstimate))

  return {
    sessionCount: completed.length,
    totalDuration: completed.reduce((sum, session) => sum + (session.actualDuration ?? 0), 0),
    averagePerceptionError: errors.length
      ? errors.reduce((sum, error) => sum + error, 0) / errors.length
      : null,
    averagePerceptionRatio: ratios.length
      ? ratios.reduce((sum, ratio) => sum + ratio, 0) / ratios.length
      : null,
  }
}

export function formatDuration(totalSeconds: number): string {
  const safeSeconds = Math.max(0, Math.round(totalSeconds))
  const hours = Math.floor(safeSeconds / 3600)
  const minutes = Math.floor((safeSeconds % 3600) / 60)
  const seconds = safeSeconds % 60
  const paddedMinutes = String(minutes).padStart(2, '0')
  const paddedSeconds = String(seconds).padStart(2, '0')
  return hours > 0
    ? `${String(hours).padStart(2, '0')}:${paddedMinutes}:${paddedSeconds}`
    : `${paddedMinutes}:${paddedSeconds}`
}

export function formatSignedDuration(seconds: number): string {
  const prefix = seconds >= 0 ? '+' : '−'
  return `${prefix}${formatDuration(Math.abs(seconds))}`
}

export interface FocusClock {
  wallNow(): number
  monotonicNow(): number
}

const browserClock: FocusClock = {
  wallNow: () => Date.now(),
  monotonicNow: () => performance.now(),
}

/**
 * Timestamp-based timer. The monotonic clock avoids wall-clock corrections while
 * the wall clock keeps elapsed time accurate across browser suspension and sleep.
 */
export class FocusTimerEngine {
  private readonly startedWallTime: number
  private readonly startedMonotonicTime: number
  private readonly clock: FocusClock

  constructor(
    startedWallTime?: number,
    startedMonotonicTime?: number,
    clock: FocusClock = browserClock
  ) {
    this.clock = clock
    this.startedWallTime = startedWallTime ?? clock.wallNow()
    this.startedMonotonicTime = startedMonotonicTime ?? clock.monotonicNow()
  }

  elapsedMilliseconds(): number {
    const wallElapsed = this.clock.wallNow() - this.startedWallTime
    const monotonicElapsed = this.clock.monotonicNow() - this.startedMonotonicTime
    return Math.max(0, wallElapsed, monotonicElapsed)
  }

  elapsedSeconds(): number {
    return this.elapsedMilliseconds() / 1000
  }

  hasReached(durationSeconds: number): boolean {
    return this.elapsedSeconds() >= Math.max(0, durationSeconds)
  }

  displayedElapsedSeconds(perceivedRate: number): number {
    return this.elapsedSeconds() * clampPerceivedRate(perceivedRate)
  }
}

export function clampPerceivedRate(rate: number): number {
  return Math.min(1, Math.max(0.25, rate))
}

export function perceivedRateSampleRange(
  centerRate: number,
  jitter: number
): { min: number; max: number } {
  const center = clampPerceivedRate(centerRate)
  const spread = Math.max(0, jitter)
  const roundRate = (rate: number) => Math.round(rate * 100) / 100
  return {
    min: roundRate(clampPerceivedRate(center - spread)),
    max: roundRate(clampPerceivedRate(center + spread)),
  }
}

export function randomPerceivedRate(
  centerRate: number,
  jitter: number,
  random: () => number = Math.random
): number {
  const { min, max } = perceivedRateSampleRange(centerRate, jitter)
  if (max <= min) return min
  const rate = min + random() * (max - min)
  return Math.round(rate * 100) / 100
}

export function randomDurationSeconds(
  minimumMinutes: number,
  maximumMinutes: number,
  random: () => number = Math.random
): number {
  const minimum = Math.min(minimumMinutes, maximumMinutes)
  const maximum = Math.max(minimumMinutes, maximumMinutes)
  const seconds = minimum * 60 + random() * (maximum - minimum) * 60
  return Math.round(seconds)
}

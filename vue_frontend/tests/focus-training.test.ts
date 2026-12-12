import assert from 'node:assert/strict'
import test from 'node:test'
import {
  FocusTimerEngine,
  perceivedRateSampleRange,
  randomDurationSeconds,
  randomPerceivedRate,
  type FocusClock,
} from '../src/focus-training/services/focusTimerEngine'
import {
  calculatePerceptionRatio,
  calculateSummary,
  formatDuration,
} from '../src/focus-training/services/perceptionCalculator'
import type { FocusTrainingSession } from '../src/focus-training/types/focusTraining'

test('timer uses timestamp differences and survives a suspended monotonic clock', () => {
  let wall = 1_000
  let monotonic = 500
  const clock: FocusClock = {
    wallNow: () => wall,
    monotonicNow: () => monotonic,
  }
  const timer = new FocusTimerEngine(undefined, undefined, clock)

  wall += 10_000
  monotonic += 2_000

  assert.equal(timer.elapsedSeconds(), 10)
  assert.equal(timer.hasReached(9), true)
})

test('distorted elapsed time changes display only', () => {
  let now = 0
  const clock: FocusClock = {
    wallNow: () => now,
    monotonicNow: () => now,
  }
  const timer = new FocusTimerEngine(undefined, undefined, clock)
  now = 600_000

  assert.equal(timer.elapsedSeconds(), 600)
  assert.equal(timer.displayedElapsedSeconds(0.5), 300)
  assert.equal(timer.hasReached(600), true)
})

test('perception ratio represents subjective time divided by actual time', () => {
  assert.equal(calculatePerceptionRatio(600, 900), 2 / 3)
  assert.equal(calculatePerceptionRatio(600, 0), undefined)
})

test('random duration remains inside the configured range', () => {
  assert.equal(randomDurationSeconds(8, 20, () => 0), 480)
  assert.equal(randomDurationSeconds(8, 20, () => 1), 1200)
  assert.equal(randomDurationSeconds(20, 8, () => 0.5), 840)
})

test('random perceived rate stays inside the sample range', () => {
  assert.deepEqual(perceivedRateSampleRange(0.55, 0.15), { min: 0.4, max: 0.7 })
  assert.equal(randomPerceivedRate(0.55, 0.15, () => 0), 0.4)
  assert.equal(randomPerceivedRate(0.55, 0.15, () => 1), 0.7)
  assert.equal(randomPerceivedRate(0.3, 0.2, () => 0), 0.25)
  assert.equal(randomPerceivedRate(0.95, 0.2, () => 1), 1)
})

test('summary includes completed sessions with measured durations', () => {
  const session: FocusTrainingSession = {
    id: 'one',
    startTime: 1_000,
    endTime: 901_000,
    targetDuration: 600,
    actualDuration: 900,
    subjectiveEstimate: 600,
    mode: 'estimation',
    difficulty: 1,
    interruptions: 2,
    timePeekCount: 0,
    perceptionRatio: 2 / 3,
    completed: true,
    status: 'completed',
  }

  assert.deepEqual(calculateSummary([session]), {
    sessionCount: 1,
    totalDuration: 900,
    averagePerceptionError: 300,
    averagePerceptionRatio: 2 / 3,
  })
  assert.equal(formatDuration(900), '15:00')
})

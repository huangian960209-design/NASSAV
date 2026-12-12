import assert from 'node:assert/strict'
import test from 'node:test'

const {
  saveAddResourceDraftState,
  restoreAddResourceDraftState,
  clearAddResourceDraftState,
  saveRecentAddResult,
  restoreRecentAddResult,
  restoreRecentAddResultEnvelope,
  shouldShowRecentAddResultToast,
  markRecentAddResultToastShown,
  shouldShowDraftRestoreToast,
  markDraftRestoreToastShown,
  clearDraftRestoreToastShown,
} = await import('../src/stores/addResourceDraftState.js')

test('add resource draft state survives navigation and corrupt data is discarded', () => {
  const values = new Map()
  const storage = {
    setItem: (key, value) => values.set(key, value),
    getItem: (key) => values.get(key) ?? null,
    removeItem: (key) => values.delete(key),
  }
  const state = { pendingAvids: ['SSIS-469', 'ABC-001'], source: 'missav' }
  saveAddResourceDraftState(state, storage)
  assert.deepEqual(restoreAddResourceDraftState(storage), state)
  clearAddResourceDraftState(storage)
  assert.equal(restoreAddResourceDraftState(storage), null)
  storage.setItem('nassav:add-resource:draft', '{bad json')
  assert.equal(restoreAddResourceDraftState(storage), null)
  assert.equal(storage.getItem('nassav:add-resource:draft'), null)
})

test('recent add result survives reload and expires after 24 hours', () => {
  const values = new Map()
  const storage = {
    setItem: (key, value) => values.set(key, value),
    getItem: (key) => values.get(key) ?? null,
    removeItem: (key) => values.delete(key),
  }
  const now = 1_000_000
  const result = {
    total: 1,
    jobs: [{ avid: 'SSIS-469', task_id: 'job-1' }],
    queued: ['SSIS-469'],
  }

  saveRecentAddResult(result, storage, now)
  assert.deepEqual(restoreRecentAddResult(storage, now + 1000), result)
  const envelope = restoreRecentAddResultEnvelope(storage, now + 1000)
  assert.equal(envelope.savedAt, now)
  assert.deepEqual(envelope.result, result)
  assert.equal(restoreRecentAddResult(storage, now + 24 * 60 * 60 * 1000 + 1), null)
  assert.equal(storage.getItem('nassav:add-resource:recent-result:v1'), null)
})

test('restore toasts show once per tab session', () => {
  const sessionValues = new Map()
  const sessionStorage = {
    setItem: (key, value) => sessionValues.set(key, value),
    getItem: (key) => sessionValues.get(key) ?? null,
    removeItem: (key) => sessionValues.delete(key),
  }
  const savedAt = 42

  assert.equal(shouldShowRecentAddResultToast(savedAt, sessionStorage), true)
  markRecentAddResultToastShown(savedAt, sessionStorage)
  assert.equal(shouldShowRecentAddResultToast(savedAt, sessionStorage), false)
  assert.equal(shouldShowRecentAddResultToast(savedAt + 1, sessionStorage), true)

  assert.equal(shouldShowDraftRestoreToast(sessionStorage), true)
  markDraftRestoreToastShown(sessionStorage)
  assert.equal(shouldShowDraftRestoreToast(sessionStorage), false)
  clearDraftRestoreToastShown(sessionStorage)
  assert.equal(shouldShowDraftRestoreToast(sessionStorage), true)
})

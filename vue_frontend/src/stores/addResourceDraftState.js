const STATE_KEY = 'nassav:add-resource:draft'
const RECENT_RESULT_KEY = 'nassav:add-resource:recent-result:v1'
const RECENT_RESULT_TOAST_KEY = 'nassav:add-resource:recent-result-toast:v1'
const DRAFT_RESTORE_TOAST_KEY = 'nassav:add-resource:draft-restore-toast:v1'
const RECENT_RESULT_TTL_MS = 24 * 60 * 60 * 1000

export function saveAddResourceDraftState(state, storage = window.sessionStorage) {
  storage.setItem(STATE_KEY, JSON.stringify(state))
}

export function restoreAddResourceDraftState(storage = window.sessionStorage) {
  const raw = storage.getItem(STATE_KEY)
  if (!raw) return null
  try {
    const state = JSON.parse(raw)
    if (!state || typeof state !== 'object' || Array.isArray(state))
      throw new Error('Invalid state')
    return state
  } catch {
    storage.removeItem(STATE_KEY)
    return null
  }
}

export function clearAddResourceDraftState(storage = window.sessionStorage) {
  storage.removeItem(STATE_KEY)
}

export function saveRecentAddResult(result, storage = window.localStorage, now = Date.now()) {
  if (!result) {
    storage.removeItem(RECENT_RESULT_KEY)
    return
  }
  storage.setItem(RECENT_RESULT_KEY, JSON.stringify({ savedAt: now, result }))
}

export function restoreRecentAddResult(storage = window.localStorage, now = Date.now()) {
  const envelope = restoreRecentAddResultEnvelope(storage, now)
  return envelope?.result ?? null
}

export function restoreRecentAddResultEnvelope(storage = window.localStorage, now = Date.now()) {
  const raw = storage.getItem(RECENT_RESULT_KEY)
  if (!raw) return null
  try {
    const saved = JSON.parse(raw)
    if (
      !saved ||
      typeof saved !== 'object' ||
      !saved.result ||
      typeof saved.savedAt !== 'number' ||
      now - saved.savedAt > RECENT_RESULT_TTL_MS
    ) {
      throw new Error('Invalid or expired result')
    }
    return { result: saved.result, savedAt: saved.savedAt }
  } catch {
    storage.removeItem(RECENT_RESULT_KEY)
    return null
  }
}

export function shouldShowRecentAddResultToast(
  savedAt,
  sessionStorage = window.sessionStorage
) {
  if (typeof savedAt !== 'number') return false
  return sessionStorage.getItem(RECENT_RESULT_TOAST_KEY) !== String(savedAt)
}

export function markRecentAddResultToastShown(
  savedAt,
  sessionStorage = window.sessionStorage
) {
  if (typeof savedAt !== 'number') return
  sessionStorage.setItem(RECENT_RESULT_TOAST_KEY, String(savedAt))
}

export function shouldShowDraftRestoreToast(sessionStorage = window.sessionStorage) {
  return sessionStorage.getItem(DRAFT_RESTORE_TOAST_KEY) !== '1'
}

export function markDraftRestoreToastShown(sessionStorage = window.sessionStorage) {
  sessionStorage.setItem(DRAFT_RESTORE_TOAST_KEY, '1')
}

export function clearDraftRestoreToastShown(sessionStorage = window.sessionStorage) {
  sessionStorage.removeItem(DRAFT_RESTORE_TOAST_KEY)
}

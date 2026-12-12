import {
  mergeImportedSavedPlaybackQueues,
  persistSavedPlaybackQueues,
} from './saved-playback-queues.js'

export const DESKTOP_SAVED_QUEUE_IMPORT_URL = '/nassav/desktop/import/saved-playback-queues.json'

/**
 * @param {import('./saved-playback-queues.js').SavedPlaybackQueue[]} current
 * @returns {Promise<import('./saved-playback-queues.js').SavedPlaybackQueue[] | null>}
 */
export async function applyDesktopSavedQueueImport(current) {
  let response
  try {
    response = await fetch(DESKTOP_SAVED_QUEUE_IMPORT_URL, { credentials: 'same-origin' })
  } catch {
    return null
  }
  if (response.status === 404) {
    return null
  }
  if (!response.ok) {
    throw new Error('無法讀取待匯入的收藏佇列')
  }
  const contentType = response.headers?.get?.('content-type') || ''
  if (contentType && !contentType.includes('json')) {
    return null
  }
  let imported
  try {
    imported = await response.json()
  } catch {
    return null
  }
  if (!Array.isArray(imported) || !imported.length) {
    await acknowledgeDesktopSavedQueueImport()
    return null
  }
  const merged = mergeImportedSavedPlaybackQueues(current, imported)
  persistSavedPlaybackQueues(merged)
  await acknowledgeDesktopSavedQueueImport()
  return merged
}

async function acknowledgeDesktopSavedQueueImport() {
  try {
    await fetch(DESKTOP_SAVED_QUEUE_IMPORT_URL, { method: 'DELETE', credentials: 'same-origin' })
  } catch {
    // Best-effort cleanup; import file may remain for retry.
  }
}

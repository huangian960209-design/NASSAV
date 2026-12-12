/** @typedef {() => void} PreviewSlotWaiter */
/** @typedef {() => void} PreviewEvictionHandler */

export const CARD_PREVIEW_MAX_CONCURRENT = 6
export const WALL_PREVIEW_MAX_CONCURRENT = 28

/** @type {string[]} FIFO：最早取得 slot 的在陣列前端 */
const activePreviewOrder = []

/** @type {Set<PreviewSlotWaiter>} */
const slotWaiters = new Set()

/** @type {Map<string, PreviewEvictionHandler>} */
const evictionHandlers = new Map()

function normalizePreviewId(previewId) {
  return String(previewId || '').trim()
}

function removeFromActiveOrder(id) {
  const index = activePreviewOrder.indexOf(id)
  if (index === -1) return false
  activePreviewOrder.splice(index, 1)
  return true
}

function evictOldestPreviewSlot() {
  const oldest = activePreviewOrder.shift()
  if (!oldest) return
  const handler = evictionHandlers.get(oldest)
  if (handler) {
    try {
      handler()
    } catch {
      /* ignore */
    }
  }
}

export function registerPreviewEvictionHandler(previewId, handler) {
  const id = normalizePreviewId(previewId)
  if (!id || typeof handler !== 'function') return
  evictionHandlers.set(id, handler)
}

export function unregisterPreviewEvictionHandler(previewId) {
  const id = normalizePreviewId(previewId)
  if (!id) return
  evictionHandlers.delete(id)
}

export function tryAcquirePreviewSlot(previewId, maxConcurrent = CARD_PREVIEW_MAX_CONCURRENT) {
  const id = normalizePreviewId(previewId)
  if (!id) return false
  if (activePreviewOrder.includes(id)) return true

  const limit = Math.max(1, Number(maxConcurrent) || CARD_PREVIEW_MAX_CONCURRENT)
  while (activePreviewOrder.length >= limit) {
    evictOldestPreviewSlot()
  }

  activePreviewOrder.push(id)
  return true
}

export function releasePreviewSlot(previewId) {
  const id = normalizePreviewId(previewId)
  if (!id || !removeFromActiveOrder(id)) return
  for (const notify of [...slotWaiters]) {
    try {
      notify()
    } catch {
      /* ignore */
    }
  }
}

/** @returns {Promise<boolean>} */
export function waitForPreviewSlot(
  previewId,
  { timeoutMs = 8000, maxConcurrent = CARD_PREVIEW_MAX_CONCURRENT } = {}
) {
  const id = normalizePreviewId(previewId)
  if (!id) return Promise.resolve(false)
  if (tryAcquirePreviewSlot(id, maxConcurrent)) return Promise.resolve(true)

  return new Promise((resolve) => {
    let settled = false
    const finish = (ok) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      slotWaiters.delete(onNotify)
      resolve(ok)
    }

    const onNotify = () => {
      if (tryAcquirePreviewSlot(id, maxConcurrent)) finish(true)
    }

    const timer = setTimeout(() => finish(false), timeoutMs)
    slotWaiters.add(onNotify)
  })
}

export function getActivePreviewCount() {
  return activePreviewOrder.length
}

/** 停止指定 AVID 的卡片 hover 預覽（釋放串流 slot）。 */
export function stopPreviewForAvid(avid) {
  const id = normalizePreviewId(avid)
  if (!id) return
  const handler = evictionHandlers.get(id)
  if (handler) {
    try {
      handler()
    } catch {
      /* ignore */
    }
  }
  removeFromActiveOrder(id)
}

/** @internal */
export function resetPreviewSlotsForTests() {
  activePreviewOrder.length = 0
  slotWaiters.clear()
  evictionHandlers.clear()
}

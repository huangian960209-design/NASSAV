const STORAGE_KEY = 'nassav.groupListPins.v1'

/** @typedef {'genres' | 'actors' | 'publishers' | 'series' | 'collections'} GroupListPinScope */

/**
 * @param {Storage | undefined} storage
 * @returns {Record<string, number[]>}
 */
function readAll(storage) {
  if (!storage) return {}
  try {
    const raw = storage.getItem(STORAGE_KEY)
    if (!raw) return {}
    const parsed = JSON.parse(raw)
    if (!parsed || typeof parsed !== 'object') return {}
    return parsed
  } catch {
    return {}
  }
}

/**
 * @param {Storage | undefined} storage
 * @param {Record<string, number[]>} data
 */
function writeAll(storage, data) {
  if (!storage) return
  storage.setItem(STORAGE_KEY, JSON.stringify(data))
}

/**
 * @param {GroupListPinScope} scope
 * @param {Storage | undefined} [storage]
 * @returns {number[]}
 */
export function loadGroupListPins(
  scope,
  storage = typeof localStorage !== 'undefined' ? localStorage : undefined
) {
  const all = readAll(storage)
  const list = all[scope]
  if (!Array.isArray(list)) return []
  return list.map((id) => Number(id)).filter((id) => Number.isFinite(id) && id > 0)
}

/**
 * @param {GroupListPinScope} scope
 * @param {number[]} ids
 * @param {Storage | undefined} [storage]
 */
export function saveGroupListPins(
  scope,
  ids,
  storage = typeof localStorage !== 'undefined' ? localStorage : undefined
) {
  const all = readAll(storage)
  all[scope] = ids
  writeAll(storage, all)
}

/**
 * @param {number} id
 * @param {number[]} current
 * @returns {number[]}
 */
export function toggleGroupListPin(id, current) {
  const numericId = Number(id)
  if (!Number.isFinite(numericId) || numericId <= 0) return current
  const index = current.indexOf(numericId)
  if (index >= 0) {
    return current.filter((item) => item !== numericId)
  }
  return [numericId, ...current.filter((item) => item !== numericId)]
}

/**
 * @param {{ id: number }[]} groups
 * @param {number[]} pinnedIds
 * @returns {{ id: number }[]}
 */
export function sortGroupsByPins(groups, pinnedIds) {
  if (!Array.isArray(groups) || groups.length === 0) return []
  if (!Array.isArray(pinnedIds) || pinnedIds.length === 0) return [...groups]

  const byId = new Map(groups.map((g) => [g.id, g]))
  const pinnedSet = new Set(pinnedIds)
  const pinned = pinnedIds.map((id) => byId.get(id)).filter(Boolean)
  const unpinned = groups.filter((g) => !pinnedSet.has(g.id))
  return [...pinned, ...unpinned]
}

/** Playback wall download petal. The resource library adds 全部 in front of these. */
export const WHEEL_DOWNLOAD_CHOICES = [
  { value: 'downloaded', label: '已下載' },
  { value: 'missing', label: '未下載' },
]

/** Resource library and actor page: 全部, then the playback-wall pair. */
export const RESOURCE_DOWNLOAD_CHOICES = [
  { value: 'all', label: '全部' },
  ...WHEEL_DOWNLOAD_CHOICES,
]

/** Actor-page cast petal. Empty value is 全部. solo is one actor, multi is two or more. */
export const CAST_SIZE_CHOICES = [
  { value: '', label: '全部' },
  { value: 'solo', label: '單人' },
  { value: 'multi', label: '多人作品' },
]

/** Ordered wheel choices: 全部, pinned library items, then the rest by count. */

export function orderWheelOptions(groups, pinnedIds = []) {
  const items = (Array.isArray(groups) ? groups : [])
    .map((group) => ({
      value: String(group?.id ?? ''),
      label: String(group?.name || '').trim(),
      count: Number(group?.resource_count) || 0,
      id: Number(group?.id),
    }))
    .filter((item) => item.label && Number.isFinite(item.id) && item.id > 0)

  const unique = []
  const seenValues = new Set()
  for (const item of items) {
    if (seenValues.has(item.value)) continue
    seenValues.add(item.value)
    unique.push(item)
  }

  const pins = (Array.isArray(pinnedIds) ? pinnedIds : [])
    .map((id) => Number(id))
    .filter((id) => Number.isFinite(id) && id > 0)
  const pinnedSet = new Set(pins)
  const byId = new Map(unique.map((item) => [item.id, item]))
  const pinned = pins.map((id) => byId.get(id)).filter(Boolean)
  const rest = unique
    .filter((item) => !pinnedSet.has(item.id))
    .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label, 'zh-Hant'))

  return [{ value: '', label: '全部' }, ...pinned, ...rest]
}

/** Four fan cells. Each cell holds a different choice. 全部 leaves the rest blank. */
export function fanWindow(options, selectedValue, count = 4) {
  const list = Array.isArray(options) ? options : []
  const blanks = () => Array.from({ length: count }, () => null)
  if (!list.length) return blanks()
  let start = list.findIndex((item) => item.value === selectedValue)
  if (start < 0) start = 0
  const selected = list[start]
  if (!selected.value) {
    return [selected, ...blanks().slice(1)]
  }
  const seen = new Set()
  const cells = []
  for (let step = 0; step < list.length && cells.length < count; step += 1) {
    const item = list[(start + step) % list.length]
    if (seen.has(item.value)) break
    seen.add(item.value)
    cells.push(item)
  }
  while (cells.length < count) cells.push(null)
  return cells
}

/**
 * Move one fan cell along its own choices.
 * Sibling cells stay put, and a value held by a sibling is skipped.
 * '' is 全部 and clears unlocked cells. null is the blank choice.
 * A locked cell keeps its value.
 */
export function stepFanCell(options, cells, index, direction, locked = []) {
  const count = 4
  const current = Array.from({ length: count }, (_, cellIndex) => {
    const value = Array.isArray(cells) ? cells[cellIndex] : null
    return value == null ? null : String(value)
  })
  const locks = Array.from({ length: count }, (_, cellIndex) => Boolean(locked?.[cellIndex]))
  if (!Number.isInteger(index) || index < 0 || index >= count || locks[index]) return current

  const taken = new Set(current.filter((value, cellIndex) => cellIndex !== index && value))
  const choices = []
  if (!taken.has('')) choices.push('')
  const seen = new Set(choices)
  for (const item of Array.isArray(options) ? options : []) {
    const value = String(item?.value ?? '')
    if (!value || taken.has(value) || seen.has(value)) continue
    seen.add(value)
    choices.push(value)
  }
  choices.push(null)

  const mine = current[index]
  const updated = current.slice()
  let next = null
  if (mine == null && direction > 0) {
    next = choices.find((value) => value) ?? ''
  } else {
    let pos = choices.findIndex((value) => value === mine)
    if (pos < 0) pos = choices.lastIndexOf(null)
    next = choices[(pos + direction + choices.length) % choices.length]
  }
  updated[index] = next
  if (next === '') {
    for (let cellIndex = 0; cellIndex < count; cellIndex += 1) {
      if (cellIndex !== index && !locks[cellIndex]) updated[cellIndex] = null
    }
  } else if (next) {
    for (let cellIndex = 0; cellIndex < count; cellIndex += 1) {
      if (cellIndex !== index && !locks[cellIndex] && updated[cellIndex] === '') {
        updated[cellIndex] = null
      }
    }
  }
  return updated
}

/**
 * Put a fan back to its opening state.
 * With no concrete choice left, the first unlocked cell is 全部 and the rest are blank.
 * A locked cell keeps its value.
 */
export function resetFanCells(cells, locked = []) {
  const count = 4
  const current = Array.from({ length: count }, (_, cellIndex) => {
    const value = Array.isArray(cells) ? cells[cellIndex] : null
    return value == null ? null : String(value)
  })
  const locks = Array.from({ length: count }, (_, cellIndex) => Boolean(locked?.[cellIndex]))
  const next = current.map((value, cellIndex) => (locks[cellIndex] ? value : null))
  const concrete = next.some((value) => value)
  if (!concrete) {
    const kept = next.findIndex((value) => value === '')
    const index = kept >= 0 ? kept : next.findIndex((_, cellIndex) => !locks[cellIndex])
    if (index >= 0) next[index] = ''
  }
  return next
}

/** Concrete cell values apply together. 全部 alone clears the facet. */
export function fanFilterValue(cells) {
  const list = Array.isArray(cells) ? cells : []
  const concrete = list.filter((value) => value).map((value) => String(value))
  return concrete.join(',')
}

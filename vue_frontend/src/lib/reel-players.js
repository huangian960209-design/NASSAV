// 直向劇院的播放器池：固定幾個實體 <video>，依目前位置決定每個播放器掛哪一段，
// 讓上一支、目前、往下數支都先對好精華起點，連續快滑時盡量不頓。

export const REEL_PREFETCH_AHEAD = 2
export const REEL_PREFETCH_BEHIND = 1

/**
 * 池大小＝往下預備數＋上一支＋目前。
 *
 * @param {number} [ahead]
 * @param {number} [behind]
 * @returns {number}
 */
export function reelPoolSize(ahead = REEL_PREFETCH_AHEAD, behind = REEL_PREFETCH_BEHIND) {
  const a = Math.max(0, Number(ahead) || 0)
  const b = Math.max(0, Number(behind) || 0)
  return a + b + 1
}

/**
 * 產生固定的播放器 id 清單（p0、p1…）。
 *
 * @param {number} size
 * @returns {string[]}
 */
export function reelPlayerIds(size) {
  const count = Math.max(1, Number(size) || 1)
  return Array.from({ length: count }, (_, index) => `p${index}`)
}

/**
 * 依目前 index 算出需要預備的 clip key 與優先序。
 * 優先序：目前 > 下一支 > 上一支 > 再下一支…，讓最可能馬上要看的先載。
 *
 * @param {string[]} keys 每一段精華的唯一 key，順序同清單
 * @param {number} index 目前所在的全域 index
 * @param {number} [ahead]
 * @param {number} [behind]
 * @returns {{ key: string, index: number, role: 'current' | 'next' | 'prev', offset: number }[]}
 */
export function desiredReelKeys(
  keys,
  index,
  ahead = REEL_PREFETCH_AHEAD,
  behind = REEL_PREFETCH_BEHIND
) {
  const list = Array.isArray(keys) ? keys : []
  const out = []
  const seen = new Set()
  const push = (offset, role) => {
    const i = index + offset
    if (i < 0 || i >= list.length) return
    const key = list[i]
    if (!key || seen.has(key)) return
    seen.add(key)
    out.push({ key, index: i, role, offset })
  }
  push(0, 'current')
  push(1, 'next')
  for (let b = 1; b <= behind; b += 1) push(-b, 'prev')
  for (let a = 2; a <= ahead; a += 1) push(a, 'next')
  return out
}

/**
 * 把想要的 key 分配到實體播放器上：已經掛著該 key 的播放器優先沿用，
 * 其餘用空出來的播放器承接。回傳新的分配表與需要先釋放（key 變了）的播放器。
 *
 * @param {string[]} playerIds
 * @param {Record<string, string>} assigned 目前 playerId -> key
 * @param {{ key: string }[]} desired
 * @returns {{ assignments: Record<string, string>, evict: string[] }}
 */
export function assignReelPlayers(playerIds, assigned, desired) {
  const ids = Array.isArray(playerIds) ? playerIds : []
  const desiredKeys = []
  const wanted = new Set()
  for (const entry of Array.isArray(desired) ? desired : []) {
    if (!entry?.key || wanted.has(entry.key)) continue
    wanted.add(entry.key)
    desiredKeys.push(entry.key)
  }

  const next = {}
  const taken = new Set()
  for (const id of ids) {
    const key = assigned?.[id]
    if (key && wanted.has(key) && !taken.has(key)) {
      next[id] = key
      taken.add(key)
    }
  }

  const freeIds = ids.filter((id) => !(id in next))
  const remaining = desiredKeys.filter((key) => !taken.has(key))
  for (const id of freeIds) {
    next[id] = remaining.shift() || ''
  }

  const evict = ids.filter((id) => {
    const before = assigned?.[id] || ''
    return before && before !== next[id]
  })

  return { assignments: next, evict }
}

/**
 * 找出掛著某個 key 的播放器 id。
 *
 * @param {string[]} playerIds
 * @param {Record<string, string>} assigned
 * @param {string} key
 * @returns {string}
 */
export function playerForKey(playerIds, assigned, key) {
  if (!key) return ''
  for (const id of Array.isArray(playerIds) ? playerIds : []) {
    if (assigned?.[id] === key) return id
  }
  return ''
}

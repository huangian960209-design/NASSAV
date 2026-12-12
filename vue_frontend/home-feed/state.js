export const PAGE_SIZE = 10
export const tabs = [
  { id: 'random', label: '為我推薦' },
  { id: 'added', label: '最近加入' },
  { id: 'favorite', label: '我的精選' },
  { id: 'continue', label: '繼續觀看' },
]

export function createFeedState() {
  return { items: [], page: 1, loading: false, loaded: false, done: false, error: '', scroll: 0 }
}

function shuffle(items, random) {
  const result = [...items]
  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1))
    ;[result[i], result[j]] = [result[j], result[i]]
  }
  return result
}

// Randomize server pages and their contents once per application session.
// Keep normal paged requests: do not download the whole library up front.
export function createRandomFeed(api, random = Math.random) {
  let pages = null
  let first = null
  let total = 0
  return async function next() {
    if (!pages) {
      first = await api.getList({ page: 1, page_size: PAGE_SIZE, sort_by: 'metadata_create_time', order: 'desc' })
      total = Number(first.pagination?.total)
      if (!Number.isFinite(total) || total < 0) throw new Error('無法取得資源庫數量，請重試')
      pages = shuffle(Array.from({ length: Math.ceil(total / PAGE_SIZE) }, (_, index) => index + 1), random)
    }
    if (!pages.length) return { items: [], more: false, total }
    const page = pages[0]
    const response = page === 1 ? first : await api.getList({
      page, page_size: PAGE_SIZE, sort_by: 'metadata_create_time', order: 'desc',
    })
    pages.shift() // A failed request remains available for retry.
    if (page === 1) first = null
    return { items: shuffle(response.data || [], random), more: pages.length > 0, total }
  }
}

export function mergeResources(existing, incoming) {
  const map = new Map(existing.map(item => [item.avid, item]))
  for (const item of incoming) {
    if (!item?.avid) continue
    if (map.has(item.avid)) Object.assign(map.get(item.avid), item)
    else map.set(item.avid, item)
  }
  return [...map.values()]
}

export function unfinished(item) {
  const position = Number(item.playback_position_seconds) || 0
  const duration = Number(item.duration) || 0
  return !!item.last_watched_at && position > 0 && !item.watched && (!duration || position < duration)
}

export function hasNext(response, page) {
  const pagination = response.pagination
  if (pagination?.total != null) return page * PAGE_SIZE < Number(pagination.total)
  return (response.data || []).length === PAGE_SIZE
}

export async function fetchFeedPage(api, tab, page) {
  const base = { page, page_size: PAGE_SIZE, order: 'desc' }
  if (tab === 'favorite') {
    // The existing API has no OR filter: union its two supported filters.
    const responses = await Promise.all([
      api.getList({ ...base, is_favorite: true, sort_by: 'rating' }),
      api.getList({ ...base, min_rating: 3, sort_by: 'rating' }),
    ])
    return {
      items: mergeResources([], responses.flatMap(response => response.data || []))
        .sort((a, b) => (b.rating || 0) - (a.rating || 0)),
      more: responses.some(response => hasNext(response, page)),
    }
  }
  const response = await api.getList({
    ...base,
    sort_by: tab === 'continue' ? 'last_watched_time' : 'metadata_create_time',
    ...(tab === 'continue' ? { watched: false } : {}),
  })
  return {
    items: tab === 'continue' ? (response.data || []).filter(unfinished) : response.data || [],
    more: hasNext(response, page),
    total: response.pagination?.total,
  }
}

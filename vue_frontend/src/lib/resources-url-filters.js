/** Shareable URL query state for resource list views (see filter.js for search syntax). */

export const RESOURCES_LIST_DEFAULTS = {
  page: 1,
  pageSize: 18,
  searchQuery: '',
  filterStatus: 'all',
  sortBy: 'metadata_create_time',
  sortOrder: 'desc',
  actor: '',
  genre: '',
  publisher: '',
  series: '',
  minRating: '',
  region: '',
  genreMatch: 'any',
  fileExists: '',
}

/**
 * @param {import('vue-router').LocationQuery | Record<string, unknown>} routeQuery
 */
export function parseResourcesRouteQuery(routeQuery = {}) {
  const q = routeQuery || {}
  const page = Math.max(1, parseInt(String(q.page ?? ''), 10) || RESOURCES_LIST_DEFAULTS.page)
  const pageSize = Math.max(
    1,
    parseInt(String(q.pageSize ?? ''), 10) || RESOURCES_LIST_DEFAULTS.pageSize
  )

  return {
    page,
    pageSize,
    searchQuery: q.search != null ? String(q.search) : '',
    filterStatus: q.status != null ? String(q.status) : RESOURCES_LIST_DEFAULTS.filterStatus,
    sortBy: q.sortBy != null ? String(q.sortBy) : RESOURCES_LIST_DEFAULTS.sortBy,
    sortOrder: q.order != null ? String(q.order) : RESOURCES_LIST_DEFAULTS.sortOrder,
    actor: q.actor != null ? String(q.actor) : '',
    genre: q.genre != null ? String(q.genre) : '',
    publisher: q.publisher != null ? String(q.publisher) : '',
    series: q.series != null ? String(q.series) : '',
    minRating: q.minRating != null ? String(q.minRating) : '',
    region:
      q.region != null && String(q.region) !== 'all' && String(q.region).trim()
        ? String(q.region)
        : '',
    genreMatch: q.genreMatch === 'all' ? 'all' : 'any',
    fileExists: q.fileExists === 'true' || q.fileExists === 'false' ? String(q.fileExists) : '',
  }
}

/**
 * @param {ReturnType<typeof parseResourcesRouteQuery>} state
 * @returns {Record<string, string>}
 */
export function buildResourcesRouteQuery(state) {
  /** @type {Record<string, string>} */
  const query = { page: String(state.page || 1) }

  if (state.pageSize !== RESOURCES_LIST_DEFAULTS.pageSize) {
    query.pageSize = String(state.pageSize)
  }
  if (state.searchQuery) query.search = state.searchQuery
  if (state.filterStatus !== RESOURCES_LIST_DEFAULTS.filterStatus) {
    query.status = state.filterStatus
  }
  if (state.sortBy !== RESOURCES_LIST_DEFAULTS.sortBy) query.sortBy = state.sortBy
  if (state.sortOrder !== RESOURCES_LIST_DEFAULTS.sortOrder) query.order = state.sortOrder
  if (state.actor) query.actor = state.actor
  if (state.genre) query.genre = state.genre
  if (state.publisher) query.publisher = state.publisher
  if (state.series) query.series = state.series
  if (state.minRating) query.minRating = String(state.minRating)
  if (state.region) query.region = state.region
  if (state.genreMatch === 'all') query.genreMatch = 'all'
  if (state.fileExists === 'true' || state.fileExists === 'false') {
    query.fileExists = state.fileExists
  }

  return query
}

/**
 * @param {ReturnType<typeof parseResourcesRouteQuery>} state
 * @param {import('vue-router').LocationQuery | Record<string, unknown>} routeQuery
 */
export function resourcesRouteQueryMatchesState(state, routeQuery = {}) {
  const expected = buildResourcesRouteQuery(state)
  const fromRoute = buildResourcesRouteQuery(parseResourcesRouteQuery(routeQuery))
  return JSON.stringify(expected) === JSON.stringify(fromRoute)
}

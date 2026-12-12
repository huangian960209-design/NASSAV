/**
 * Build GET /resources (and random-pick) query params from list UI state.
 * @param {{
 *   searchQuery?: string,
 *   filterStatus?: string,
 *   actor?: string,
 *   genre?: string,
 *   publisher?: string,
 *   series?: string,
 *   minRating?: number | string,
 *   hasRating?: boolean,
 *   page?: number,
 *   pageSize?: number,
 *   sortBy?: string,
 *   sortOrder?: string,
 *   region?: string,
 *   genreMatch?: string,
 *   fileExists?: string,
 *   castSize?: string,
 * }} state
 */
export function buildResourceListParams(state = {}) {
  const params = {}
  const search = String(state.searchQuery || '').trim()
  if (search) params.search = search

  const filterStatus = state.filterStatus || 'all'
  if (filterStatus === 'watched') params.watched = true
  else if (filterStatus === 'unwatched') params.watched = false
  else if (filterStatus === 'favorite') params.is_favorite = true
  else if (filterStatus === 'rated') params.has_rating = true
  else if (filterStatus === 'unrated') params.has_rating = false
  else if (filterStatus !== 'all') params.status = filterStatus

  if (state.actor) params.actor = state.actor
  if (state.genre) params.genre = state.genre
  if (state.genre && state.genreMatch === 'all') params.genre_match = 'all'
  if (state.publisher) params.publisher = state.publisher
  if (state.series) params.series = state.series
  if (state.fileExists === 'true' || state.fileExists === 'false') {
    params.file_exists = state.fileExists
  }
  if (state.castSize === 'solo' || state.castSize === 'multi') {
    params.cast_size = state.castSize
  }

  if (state.minRating != null && state.minRating !== '') {
    params.min_rating = state.minRating
  }
  if (typeof state.hasRating === 'boolean') {
    params.has_rating = state.hasRating
  }

  if (state.page != null) params.page = state.page
  if (state.pageSize != null) params.page_size = state.pageSize
  if (state.sortBy) params.sort_by = state.sortBy
  if (state.sortOrder) params.order = state.sortOrder

  const region = String(state.region || '').trim()
  if (region && region.toLowerCase() !== 'all') params.region = region

  return params
}

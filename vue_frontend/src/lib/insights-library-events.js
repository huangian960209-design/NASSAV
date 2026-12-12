import { recordInsight } from './insights-collector.js'

/** Successful user operations only. Never retain search terms or user notes. */
export function recordLibraryResponse(config, result, emit = recordInsight) {
  const path = config?.url || ''
  const method = config?.method || 'get'
  if (path.startsWith('/insights')) return
  let payload = config?.data || {}
  if (typeof payload === 'string') payload = JSON.parse(payload)
  const status = path.match(/^\/resource\/([^/]+)\/status$/)
  if (method === 'patch' && status && Object.hasOwn(payload, 'is_favorite')) {
    emit(payload.is_favorite ? 'FAVORITE' : 'UNFAVORITE', decodeURIComponent(status[1]))
  }
  if (method === 'get' && path === '/resources' && config.params?.search) emit('SEARCH')
  if (method === 'get' && path === '/resource/metadata' && config.params?.avid)
    emit('CLICK', config.params.avid)
  if (method === 'post' && path === '/collections') emit('CREATE_PLAYLIST')
  if (method === 'post' && /^\/collections\/\d+\/items$/.test(path) && result?.added) {
    emit(payload.clip_start != null ? 'CREATE_SEGMENT' : 'FAVORITE', payload.avid)
  }
  const xVideo = path.match(/^\/xvideos\/(\d+)$/)
  if (method === 'patch' && xVideo) {
    if (Object.hasOwn(payload, 'is_favorite'))
      emit(payload.is_favorite ? 'FAVORITE' : 'UNFAVORITE', `x:${xVideo[1]}`)
    if (Object.hasOwn(payload, 'tags')) emit('TAG', `x:${xVideo[1]}`)
  }
}

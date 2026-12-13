import axios from 'axios'
import { recordLibraryResponse } from '../lib/insights-library-events.js'
import { releaseVideoPlaybackForAvid } from '../lib/release-video-playback.js'
import { installApiTransport } from '../transport/api-transport.js'

export const api = installApiTransport(
  axios.create({
    baseURL: '/nassav/api',
    timeout: 30000,
    withCredentials: true,
    withXSRFToken: true,
    xsrfCookieName: 'csrftoken',
    xsrfHeaderName: 'X-CSRFToken',
    headers: {
      'Content-Type': 'application/json',
      'Cache-Control': 'no-cache, no-store, must-revalidate',
      Pragma: 'no-cache',
      Expires: '0',
    },
  })
)

const RECOMMENDATION_REQUEST_TIMEOUT = 120000
const unauthorizedListeners = new Set()

export function onUnauthorized(listener) {
  unauthorizedListeners.add(listener)
  return () => unauthorizedListeners.delete(listener)
}

function reportUnauthorized(error) {
  if (error.response?.status !== 401 || error.config?.url === '/auth/login') return
  for (const listener of unauthorizedListeners) listener()
}

// 响应拦截器：兼容后端统一的 envelope 格式 {code, message, data}
api.interceptors.response.use(
  (response) => {
    const envelope = response.data
    if (response.status >= 200 && response.status < 300) {
      // 如果是后端的 envelope 格式
      if (envelope && typeof envelope.code !== 'undefined') {
        const c = envelope.code
        // 后端可能使用 code=0 或 HTTP 风格 code (200-299) 表示成功
        const success = c === 0 || (typeof c === 'number' && c >= 200 && c < 300)
        if (success) {
          try {
            recordLibraryResponse(response.config, envelope.data)
          } catch {
            /* Analytics never interrupts API consumers. */
          }
          const data = envelope.data
          const pagination = envelope.pagination || (data && data.pagination) || null
          return { code: envelope.code, message: envelope.message, data, pagination }
        }
        return Promise.reject({
          httpStatus: response.status,
          code: envelope.code,
          message: envelope.message,
          data: envelope.data,
        })
      }
      // 非 envelope（例如二进制文件响应）直接返回原始 response
      return response
    }
    return Promise.reject({ httpStatus: response.status, data: envelope })
  },
  (error) => {
    reportUnauthorized(error)
    if (error.response) {
      const env = error.response.data
      if (env && typeof env.code !== 'undefined') {
        return Promise.reject({
          httpStatus: error.response.status,
          code: env.code,
          message: env.message,
          data: env.data,
        })
      }
      return Promise.reject({ httpStatus: error.response.status, data: env })
    }
    return Promise.reject({ code: 500, message: '网络错误', data: null })
  }
)

export const authApi = {
  getSession: () => api.get('/auth/session'),
  setup: (username, password, avatarColor) =>
    api.post('/auth/setup', { username, password, avatar_color: avatarColor }),
  login: (username, password) => api.post('/auth/login', { username, password }),
  logout: () => api.post('/auth/logout'),
  getProfiles: () => api.get('/auth/profiles'),
  createProfile: (payload) => api.post('/auth/profiles', payload),
  updateProfile: (id, payload) => api.patch(`/auth/profiles/${id}`, payload),
  deleteProfile: (id) => api.delete(`/auth/profiles/${id}`),
}

export const insightsApi = {
  collections: () => api.get('/collections'),
  saveXProgress: (target, payload) =>
    api.post(`/xvideos/${encodeURIComponent(target.slice(2))}/progress`, payload),
  updateXVideo: (target, payload) =>
    api.patch(`/xvideos/${encodeURIComponent(target.slice(2))}`, payload),
  collection: (id) => api.get(`/collections/${id}`),
  highlights: (payload) => api.post('/insights/highlights', payload),
  settings: () => api.get('/insights/settings'),
  updateSettings: (payload) => api.patch('/insights/settings', payload),
  events: (payload) => api.post('/insights/events', payload),
  overview: (params) => api.get('/insights/overview', { params }),
  recap: (year) => api.post(`/insights/recap/${year}`),
  clear: () => api.delete('/insights/data'),
}

// 下载源管理（包含设置 Cookie）
export const sourceApi = {
  // 获取所有可用下载源列表
  getList: () => api.get('/source/list'),
  // 获取所有已设置的源 Cookie 列表
  getCookies: () => api.get('/source/cookie'),
  // 设置或自动获取 Cookie
  setCookie: (payload) => api.post('/source/cookie', payload),
  // 删除指定源的 Cookie
  deleteCookie: (source) => api.delete('/source/cookie', { params: { source } }),
}

// 用户设置管理
export const settingsApi = {
  // 获取用户设置
  get: () => api.get('/setting'),
  // 更新用户设置（支持部分更新）
  update: (payload) => api.put('/setting', payload),
}

// 推荐系统
export const recommendationApi = {
  // 获取推荐结果
  getList: (params = {}) =>
    api.get('/recommendations', {
      params,
      timeout: RECOMMENDATION_REQUEST_TIMEOUT,
    }),
  // 获取可用推荐器和策略
  getOptions: () => api.get('/recommendations/options'),
  // 获取推荐效果概览
  getMetrics: () => api.get('/recommendations/metrics'),
  // 提交推荐反馈
  submitFeedback: (payload) => api.post('/recommendations/feedback', payload),
  // 手动屏蔽推荐种子
  blockSeed: (payload) => api.post('/recommendations/seed-block', payload),
  // 取消屏蔽推荐种子
  unblockSeed: (payload) => api.delete('/recommendations/seed-block', { data: payload }),
  // 获取资源黑名单
  getAvidBlocklist: (params = {}) => api.get('/recommendations/avid-blocklist', { params }),
  // 手动加入资源黑名单
  blockAvid: (payload) => api.post('/recommendations/avid-blocklist', payload),
  // 取消资源黑名单
  unblockAvid: (payload) => api.delete('/recommendations/avid-blocklist', { data: payload }),
  // 清空推荐状态，默认由后端保留黑名单
  resetState: (payload = {}) => api.post('/recommendations/reset', payload),
  // 获取推荐封面代理地址
  getCoverUrl: (coverUrl) => {
    const base = api.defaults.baseURL.replace(/\/$/, '')
    return `${base}/recommendations/cover?url=${encodeURIComponent(coverUrl || '')}`
  },
}

// 演员管理
export const actorApi = {
  // 获取演员列表（聚合统计）
  getList: (params = {}) => api.get('/actors', { params }),
  // 获取演员筛选维度（罩杯/年龄/身高）
  getFilterFacets: () => api.get('/actors/facets'),
  // 依中英文名比对演员
  matchNames: ({ name, name_en } = {}) =>
    api.get('/actors/match', { params: { name: name || undefined, name_en: name_en || undefined } }),
  // 获取演员详情（包括外部搜索）
  getDetail: (actorId, params = {}) =>
    api.get(`/actors/${actorId}/detail`, { params, timeout: RECOMMENDATION_REQUEST_TIMEOUT }),
  // 获取演员头像图片URL
  getAvatarUrl: (actorId, { cacheBust } = {}) => {
    const base = api.defaults.baseURL.replace(/\/$/, '')
    const url = `${base}/actors/${actorId}/avatar`
    return cacheBust != null && cacheBust !== ''
      ? `${url}?v=${encodeURIComponent(String(cacheBust))}`
      : url
  },
  // 上传自订演员头像
  uploadAvatar: (actorId, file) => {
    const formData = new FormData()
    formData.append('file', file)
    return api.post(`/actors/${actorId}/avatar`, formData, {
      transformRequest: [
        (data, headers) => {
          if (headers && typeof headers.set === 'function') headers.set('Content-Type', undefined)
          else if (headers) delete headers['Content-Type']
          return data
        },
      ],
    })
  },
  // 删除自订演员头像
  deleteAvatar: (actorId) => api.delete(`/actors/${actorId}/avatar`),
  // 更新演员资料
  updateProfile: (actorId, payload) => api.put(`/actors/${actorId}/profile`, payload),
}

// 类别管理
export const genreApi = {
  // 获取类别列表（聚合统计）
  getList: (params = {}) => api.get('/genres', { params }),
  // 获取类别详情（包括外部搜索）
  getDetail: (genreId, params = {}) =>
    api.get(`/genres/${genreId}/detail`, { params, timeout: RECOMMENDATION_REQUEST_TIMEOUT }),
}

// 发行商管理
export const publisherApi = {
  getList: (params = {}) => api.get('/publishers', { params }),
}

// 系列管理
export const seriesApi = {
  getList: (params = {}) => api.get('/series', { params }),
}

// 自订收藏清单与精华片段
export const collectionsApi = {
  getList: () => api.get('/collections'),
  create: (payload) => api.post('/collections', payload),
  getDetail: (collectionId) => api.get(`/collections/${collectionId}`),
  update: (collectionId, payload) => api.patch(`/collections/${collectionId}`, payload),
  delete: (collectionId) => api.delete(`/collections/${collectionId}`),
  addItem: (collectionId, avid, clip) =>
    api.post(`/collections/${collectionId}/items`, {
      avid,
      ...(clip?.clipStart != null && clip?.clipEnd != null
        ? { clip_start: clip.clipStart, clip_end: clip.clipEnd }
        : {}),
    }),
  removeItem: (collectionId, avid, clip) =>
    api.delete(`/collections/${collectionId}/items`, {
      data: {
        avid,
        ...(clip?.clipStart != null && clip?.clipEnd != null
          ? { clip_start: clip.clipStart, clip_end: clip.clipEnd }
          : {}),
      },
    }),
  reorderItems: (collectionId, avids) =>
    api.put(`/collections/${collectionId}/items/reorder`, { avids }),
  getMembership: (avid) => api.get('/resource/collection-membership', { params: { avid } }),
}

// 资源管理
export const resourceApi = {
  // 获取所有已保存资源列表（推荐使用新的 /resources 统一入口）
  getList: (params = {}) => api.get('/resources', { params }),
  // 在目前筛选范围内加权随机抽选一部资源
  randomPick: (params = {}) => api.get('/resources/random-pick', { params }),
  // 取得目前可用的地区筛选清单
  listRegions: (params = {}) => api.get('/resources/regions', { params }),

  // 获取资源预览信息（首屏快速渲染）
  getPreview: (avid) => api.get(`/resource/${encodeURIComponent(avid)}/preview`),

  // 获取资源元数据
  // bypassCache: 是否绕过浏览器缓存（添加时间戳参数）
  getMetadata: (avid, bypassCache = false) => {
    const params = { avid }
    if (bypassCache) {
      params._t = Date.now()
    }
    return api.get('/resource/metadata', { params })
  },

  // 获取相关作品推荐
  getRelated: (avid, params = {}) =>
    api.get(`/resource/${encodeURIComponent(avid)}/related`, { params }),

  // 获取封面图片URL（基于 axios 实例的 baseURL）
  // size: 'small'|'medium'|'large' or undefined for original
  getCoverUrl: (avid, size) => {
    const base = api.defaults.baseURL.replace(/\/$/, '')
    let url = `${base}/resource/cover?avid=${encodeURIComponent(avid)}`
    if (size) url += `&size=${encodeURIComponent(size)}`
    return url
  },
  // 简单的 LRU 缓存用于封面 object URLs，避免重复下载并支持自动回收
  // keyed by avid -> objectUrl
  _coverCache: new Map(),
  _maxCoverCache: 100,
  // 以 blob 形式获取封面（服务器返回 FileResponse / 二进制）
  fetchCoverBlob: async (avid) => {
    const resp = await api.get('/resource/cover', { params: { avid }, responseType: 'blob' })
    if (resp && typeof resp.code !== 'undefined') {
      if (resp.code === 0) return resp.data
      throw resp
    }
    return resp.data
  },
  // 获取封面对应的 object URL（使用缓存，按需请求）
  getCoverObjectUrl: async (avid) => {
    if (!avid) return null
    // 已缓存直接返回（并刷新为最近使用）
    if (resourceApi._coverCache.has(avid)) {
      const url = resourceApi._coverCache.get(avid)
      // move to end to mark as recently used
      resourceApi._coverCache.delete(avid)
      resourceApi._coverCache.set(avid, url)
      return url
    }
    try {
      const blob = await resourceApi.fetchCoverBlob(avid)
      if (!blob) throw new Error('no blob')
      const obj = URL.createObjectURL(blob)
      resourceApi._coverCache.set(avid, obj)
      // enforce size limit
      if (resourceApi._coverCache.size > resourceApi._maxCoverCache) {
        const firstKey = resourceApi._coverCache.keys().next().value
        const firstUrl = resourceApi._coverCache.get(firstKey)
        try {
          URL.revokeObjectURL(firstUrl)
        } catch {
          // Ignore revoke errors
        }
        resourceApi._coverCache.delete(firstKey)
      }
      return obj
    } catch (_e) {
      // fallback to URL
      return `${api.defaults.baseURL.replace(/\/$/, '')}/resource/cover?avid=${encodeURIComponent(avid)}`
    }
  },
  // 明确撤销并删除缓存项
  revokeCoverObjectUrl: (avid) => {
    if (resourceApi._coverCache.has(avid)) {
      const url = resourceApi._coverCache.get(avid)
      try {
        URL.revokeObjectURL(url)
      } catch {
        // Ignore revoke errors
      }
      resourceApi._coverCache.delete(avid)
    }
  },

  // 添加/刷新资源时只提交任务；终态由状态接口确认
  addNew: (avid, source = 'any') => api.post('/resource/jobs', { action: 'add', avid, source }),
  refresh: (avid, params = null) =>
    api.post('/resource/jobs', { action: 'refresh', avid, ...(params || {}) }),
  submitScrapeBatch: (actions) => api.post('/resource/jobs/batch', { actions }),
  getScrapeJob: (taskId, token) =>
    api.get(`/resource/jobs/${encodeURIComponent(taskId)}`, {
      headers: { 'X-Resource-Job-Token': token },
    }),

  // 删除资源
  delete: async (avid) => {
    await releaseVideoPlaybackForAvid(avid)
    return api.delete(`/resource/${encodeURIComponent(avid)}`)
  },

  // 更新资源状态（观看状态和收藏状态）
  updateStatus: (avid, payload) =>
    api.patch(`/resource/${encodeURIComponent(avid)}/status`, payload),

  // 批量操作：body 应包含 { actions: [ {action, avid, ...}, ... ] }
  batch: async (payload) => {
    const actions = payload.actions || []
    for (const item of actions) {
      if (item?.action === 'delete-video' && item.avid) {
        await releaseVideoPlaybackForAvid(item.avid)
      }
    }
    let baseTimeout = 15000 // 基础 15 秒
    let timeoutPerItem = 3000 // 每个资源 3 秒

    // 如果 actions 为空但有 avids (旧格式兼容性处理，虽然建议统一使用 actions)
    const count = actions.length || (payload.avids ? payload.avids.length : 0)
    const actionType = actions.length > 0 ? actions[0].action : payload.action || 'unknown'

    // 根据操作类型调整
    if (actionType === 'add') {
      timeoutPerItem = 5000 // 添加操作需要抓取元数据，更耗时
    } else if (actionType === 'refresh') {
      timeoutPerItem = 4000
    }

    const timeout = baseTimeout + count * timeoutPerItem
    console.log(`[API] 批量${actionType} ${count} 个任务，超时: ${timeout}ms`)

    return api.post('/resources/batch', payload, { timeout })
  },
}

// 儲存用量與影片目錄設定
export const storageApi = {
  getStats: (params = {}) => api.get('/storage/stats', { params }),
  getPaths: () => api.get('/storage/paths'),
  updatePaths: (payload) => api.put('/storage/paths', payload),
}

// 下载管理
export const downloadApi = {
  // 获取视频文件路径
  getFilePath: (avid) => api.get('/downloads/abspath', { params: { avid } }),
  // 获取本机串流 URL
  getStreamUrl: (avid) =>
    `${api.defaults.baseURL.replace(/\/$/, '')}/downloads/${encodeURIComponent(avid)}/stream`,
  // 设定预读视窗
  setLookahead: (avid, positionSeconds, cueSeconds = 0, lookaheadSeconds = 60) =>
    api.post(`/downloads/${encodeURIComponent(avid)}/lookahead`, {
      position_seconds: positionSeconds,
      cue_seconds: cueSeconds,
      lookahead_seconds: lookaheadSeconds,
    }),
  // 释放预读视窗
  releaseLookahead: (avid, cueSeconds = 0) =>
    api.post(`/downloads/${encodeURIComponent(avid)}/lookahead`, {
      release: true,
      cue_seconds: cueSeconds,
    }),

  // 提交下载任务
  submitDownload: (avid) => api.post(`/downloads/${encodeURIComponent(avid)}`),

  // 删除下载的视频
  deleteFile: async (avid) => {
    await releaseVideoPlaybackForAvid(avid)
    return api.delete(`/downloads/${encodeURIComponent(avid)}`)
  },
  // 批量提交下载任务（动态超时）
  batchSubmit: (avids) => {
    // 基础超时 10 秒，每个任务增加 2 秒
    const timeout = 10000 + avids.length * 2000
    console.log(`[API] 批量下载 ${avids.length} 个任务，超时设置: ${timeout}ms`)
    return api.post('/downloads/batch_submit', { avids }, { timeout })
  },
}

// 任务管理
export const taskApi = {
  // 获取任务队列状态
  getQueueStatus: () => api.get('/tasks/queue/status'),
}

function buildApiUrl(path, cacheBust) {
  const base = api.defaults.baseURL.replace(/\/$/, '')
  const query = cacheBust ? `?t=${encodeURIComponent(cacheBust)}` : ''
  return `${base}${path}${query}`
}

// X (Twitter) 影片库
export const xVideoApi = {
  scan: () => api.post('/xvideos/scan', {}, { timeout: 300000 }),
  list: (params = {}) => api.get('/xvideos', { params }),
  get: (videoId) => api.get(`/xvideos/${videoId}`),
  update: (videoId, payload) => api.patch(`/xvideos/${videoId}`, payload),
  remove: (videoId) => api.delete(`/xvideos/${videoId}`),
  coverUrl: (videoId, cacheBust) => buildApiUrl(`/xvideos/${videoId}/cover`, cacheBust),
  uploadCover: (videoId, file) => {
    const formData = new FormData()
    formData.append('file', file)
    return api.post(`/xvideos/${videoId}/cover`, formData, {
      headers: { 'Content-Type': 'multipart/form-data' },
    })
  },
  deleteCover: (videoId) => api.delete(`/xvideos/${videoId}/cover`),
  streamUrl: (videoId) => buildApiUrl(`/xvideos/${videoId}/stream`),
  progress: (videoId, payload) => api.post(`/xvideos/${videoId}/progress`, payload),
  creators: (params = {}) => api.get('/xvideos/creators', { params }),
  creator: (creatorId) => api.get(`/xvideos/creators/${creatorId}`),
  avatarUrl: (creatorId, cacheBust) =>
    buildApiUrl(`/xvideos/creators/${creatorId}/avatar`, cacheBust),
  uploadAvatar: (creatorId, file) => {
    const formData = new FormData()
    formData.append('file', file)
    return api.post(`/xvideos/creators/${creatorId}/avatar`, formData, {
      headers: { 'Content-Type': 'multipart/form-data' },
    })
  },
  deleteAvatar: (creatorId) => api.delete(`/xvideos/creators/${creatorId}/avatar`),
  tags: (params = {}) => api.get('/xvideos/tags', { params }),
  tag: (tagId) => api.get(`/xvideos/tags/${tagId}`),
}

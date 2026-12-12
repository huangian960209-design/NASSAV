import { holdReelFrame, presentReelFrame } from './reel-frame-presentation.js'

/**
 * @param {HTMLVideoElement | null | undefined} video
 * @returns {string}
 */
export function videoElementStreamUrl(video) {
  if (!video) return ''
  return video.currentSrc || video.src || ''
}

/**
 * @param {HTMLVideoElement | null | undefined} video
 * @param {string} url
 */
export function isSameTheaterStreamUrl(video, url) {
  if (!video || !url) return false
  const current = videoElementStreamUrl(video)
  if (!current) return false
  if (current === url) return true
  try {
    return new URL(current, window.location.href).href === new URL(url, window.location.href).href
  } catch {
    return current.endsWith(url) || url.endsWith(current)
  }
}

/**
 * @param {HTMLVideoElement} video
 * @returns {Promise<void>}
 */
export function waitForVideoLoadedMetadata(video) {
  return new Promise((resolve, reject) => {
    if (video.readyState >= 1) {
      resolve()
      return
    }
    const onReady = () => {
      cleanup()
      resolve()
    }
    const onError = () => {
      cleanup()
      reject(new Error('video metadata load failed'))
    }
    const cleanup = () => {
      video.removeEventListener('loadedmetadata', onReady)
      video.removeEventListener('nassav:media-cancel', onCancel)
      video.removeEventListener('error', onError)
    }
    const onCancel = () => {
      cleanup()
      reject(new DOMException('Video loading cancelled', 'AbortError'))
    }
    video.addEventListener('nassav:media-cancel', onCancel)
    video.addEventListener('loadedmetadata', onReady)
    video.addEventListener('error', onError)
  })
}

export function theaterStreamIdentity(src) {
  if (!src) return null
  try {
    const url = new URL(src, 'http://local')
    const match = url.pathname.match(/\/downloads\/([^/]+)\/stream\/?$/)
    if (!match) return null
    const avid = decodeURIComponent(match[1])
    const cue = Number(url.searchParams.get('cue'))
    return { avid, cue: Number.isFinite(cue) && cue >= 0 ? cue : 0 }
  } catch {
    return null
  }
}

const RELEASED = Symbol('theater-video-released')

export function cancelTheaterVideoLoad(video) {
  if (!video) return
  video.dispatchEvent?.(new Event('nassav:media-cancel'))
  holdReelFrame(video, true)
  try {
    video.pause()
  } catch {
    /* 元素可能已經離開文件 */
  }
  video.removeAttribute('src')
  if ('srcObject' in video && video.srcObject) video.srcObject = null
  try {
    video.load()
  } catch {
    /* ignore */
  }
}

/**
 * 拆掉播放器對串流的引用，讓瀏覽器關掉這條連線。
 * 手機對同一個站點大約只會同時留六條連線，滑過的影片若不釋放，後面就載入不了。
 *
 * @param {HTMLVideoElement | null | undefined} video
 */
export function releaseTheaterVideo(video) {
  if (!video || video[RELEASED]) return
  video[RELEASED] = true
  cancelTheaterVideoLoad(video)
}

/**
 * @param {HTMLVideoElement | null | undefined} video
 * @returns {boolean}
 */
export function isTheaterVideoReleased(video) {
  return Boolean(video?.[RELEASED])
}

/**
 * @param {HTMLVideoElement | null | undefined} video
 * @param {string} url
 * @returns {Promise<void>}
 */
export async function prepareTheaterVideoStream(video, url) {
  if (!video || !url || isTheaterVideoReleased(video)) return
  if (isSameTheaterStreamUrl(video, url) && video.readyState >= 1) return
  if (!isSameTheaterStreamUrl(video, url)) {
    cancelTheaterVideoLoad(video)
    if (isTheaterVideoReleased(video)) return
    video.src = url
    video.load()
  } else {
    const loading =
      typeof HTMLMediaElement !== 'undefined' &&
      video.networkState === HTMLMediaElement.NETWORK_LOADING
    if (!loading) video.load()
  }
  await waitForVideoLoadedMetadata(video)
}

/**
 * @param {HTMLVideoElement} video
 * @returns {Promise<void>}
 */
export function waitForVideoCanPlay(video) {
  return new Promise((resolve, reject) => {
    if (video.readyState >= HTMLMediaElement.HAVE_FUTURE_DATA) {
      resolve()
      return
    }
    const onReady = () => {
      cleanup()
      resolve()
    }
    const onError = () => {
      cleanup()
      reject(new Error('video canplay failed'))
    }
    const cleanup = () => {
      video.removeEventListener('canplay', onReady)
      video.removeEventListener('nassav:media-cancel', onCancel)
      video.removeEventListener('error', onError)
    }
    const onCancel = () => {
      cleanup()
      reject(new DOMException('Video loading cancelled', 'AbortError'))
    }
    video.addEventListener('nassav:media-cancel', onCancel)
    video.addEventListener('canplay', onReady)
    video.addEventListener('error', onError)
  })
}

/**
 * 等待目前的 seek 真正完成，避免把舊位置的 readyState 誤當成新位置已可播。
 *
 * @param {HTMLVideoElement} video
 * @returns {Promise<void>}
 */
export function waitForVideoSeeked(video) {
  return new Promise((resolve, reject) => {
    if (!video.seeking) {
      resolve()
      return
    }
    const onReady = () => {
      cleanup()
      resolve()
    }
    const onError = () => {
      cleanup()
      reject(new Error('video seek failed'))
    }
    const cleanup = () => {
      video.removeEventListener('seeked', onReady)
      video.removeEventListener('nassav:media-cancel', onCancel)
      video.removeEventListener('error', onError)
    }
    const onCancel = () => {
      cleanup()
      reject(new DOMException('Video loading cancelled', 'AbortError'))
    }
    video.addEventListener('nassav:media-cancel', onCancel)
    video.addEventListener('seeked', onReady)
    video.addEventListener('error', onError)
  })
}

/**
 * 等待影片實際解碼出下一幀；不支援 VideoFrameCallback 時直接略過。
 *
 * @param {HTMLVideoElement} video
 * @param {number} [timeoutMs]
 * @returns {Promise<void>}
 */
export function waitForVideoFrame(video, timeoutMs = 750) {
  if (typeof video?.requestVideoFrameCallback !== 'function') {
    return Promise.resolve()
  }

  return new Promise((resolve) => {
    let settled = false
    let frameId = null
    const finish = () => {
      if (settled) return
      settled = true
      globalThis.clearTimeout(timerId)
      if (frameId != null && typeof video.cancelVideoFrameCallback === 'function') {
        video.cancelVideoFrameCallback(frameId)
      }
      resolve()
    }
    const timerId = globalThis.setTimeout(finish, Math.max(0, timeoutMs))
    frameId = video.requestVideoFrameCallback(finish)
  })
}

/**
 * 預載至可播放並 seek，供跨片切換時減少卡頓。
 *
 * @param {HTMLVideoElement | null | undefined} video
 * @param {string} url
 * @param {number} startSeconds
 * @returns {Promise<void>}
 */
export async function prepareTheaterVideoStreamAtTime(video, url, startSeconds) {
  if (!video || !url || isTheaterVideoReleased(video)) return
  holdReelFrame(video)
  await prepareTheaterVideoStream(video, url)
  if (isTheaterVideoReleased(video)) return
  const start = Math.max(0, Number(startSeconds) || 0)
  if (Math.abs(video.currentTime - start) > 0.05) {
    video.currentTime = start
  }
  await waitForVideoSeeked(video)
  if (isTheaterVideoReleased(video)) return
  try {
    await waitForVideoCanPlay(video)
  } catch (error) {
    if (error?.name === 'AbortError') throw error
    if (isTheaterVideoReleased(video)) return
    await waitForVideoLoadedMetadata(video)
  }
  if (isTheaterVideoReleased(video)) return
  video.pause()
  presentReelFrame(video)
}

const HLS_INSTANCE_KEY = '__nassavCardPreviewHls'

export function isHlsUrl(url) {
  return /\.m3u8(\?|#|$)/i.test(String(url || ''))
}

/**
 * 根據影片長度建立分散的預覽片段起點，並避開超出片尾的區段。
 */
export function buildPreviewSegmentStarts(
  duration,
  ratios = [0.08, 0.2, 0.32, 0.44, 0.56, 0.68, 0.8, 0.92],
  segmentSeconds = 3
) {
  const total = Number(duration)
  if (!Number.isFinite(total) || total <= 0) return []

  const segmentLength = Math.max(0, Number(segmentSeconds) || 0)
  const latestStart = Math.max(0, total - segmentLength)
  const starts = ratios.map((ratio) => {
    const normalizedRatio = Math.min(1, Math.max(0, Number(ratio) || 0))
    return Math.min(latestStart, total * normalizedRatio)
  })

  return [...new Set(starts.map((start) => Number(start.toFixed(3))))]
}

/**
 * 預覽片段的時間範圍。起點與 buildPreviewSegmentStarts 相同，每段長度為 segmentSeconds。
 */
export function buildPreviewSegments(
  duration,
  ratios = [0.08, 0.2, 0.32, 0.44, 0.56, 0.68, 0.8, 0.92],
  segmentSeconds = 3
) {
  const total = Number(duration)
  const segmentLength = Math.max(0, Number(segmentSeconds) || 0)
  return buildPreviewSegmentStarts(total, ratios, segmentLength).map((start) => ({
    start,
    end: Math.min(total, start + segmentLength),
  }))
}

/**
 * 時間落在哪一段精華裡。落在片段之間時回傳 -1。
 */
export function previewSegmentIndexAt(segments, time, epsilon = 0.05) {
  const position = Number(time) || 0
  if (!Array.isArray(segments)) return -1
  return segments.findIndex(
    (segment) => position >= segment.start - epsilon && position < segment.end - epsilon
  )
}

/**
 * 播放中若不在精華內，應跳到的時間。已在精華內則回傳 null。播完最後一段時回傳該段結尾。
 */
export function resolvePreviewPlaybackTime(segments, time, epsilon = 0.05) {
  if (!Array.isArray(segments) || !segments.length) return null
  if (previewSegmentIndexAt(segments, time, epsilon) >= 0) return null
  const position = Number(time) || 0
  const upcoming = segments.find((segment) => segment.start >= position - epsilon)
  if (upcoming) return upcoming.start
  return segments[segments.length - 1].end
}

/**
 * 下一段預覽起點。播完且不重複時回傳 -1。
 */
export function nextPreviewSegmentIndex(index, length, repeat) {
  const count = Number(length) || 0
  const current = Number(index) || 0
  if (count <= 0 || current < 0) return -1
  if (current < count) return current
  return repeat ? current % count : -1
}

/**
 * @param {HTMLVideoElement} videoEl
 */
/**
 * 暫停預覽解碼與 HLS 拉流，保留目前畫面與播放位置。
 * @param {HTMLVideoElement} videoEl
 */
export function pausePreviewPlayback(videoEl) {
  if (!videoEl) return
  videoEl.pause()
  const hls = videoEl[HLS_INSTANCE_KEY]
  if (hls && typeof hls.stopLoad === 'function') hls.stopLoad()
}

/**
 * 從暫停位置繼續預覽。
 * @param {HTMLVideoElement} videoEl
 */
export function resumePreviewPlayback(videoEl) {
  if (!videoEl) return Promise.resolve()
  const hls = videoEl[HLS_INSTANCE_KEY]
  if (hls && typeof hls.startLoad === 'function') hls.startLoad()
  return videoEl.play()
}

export function detachPreviewSource(videoEl) {
  if (!videoEl) return
  const hls = videoEl[HLS_INSTANCE_KEY]
  if (hls) {
    try {
      hls.destroy()
    } catch {
      /* ignore */
    }
    delete videoEl[HLS_INSTANCE_KEY]
  }
  videoEl.pause()
  videoEl.removeAttribute('src')
  if (videoEl.srcObject) {
    videoEl.srcObject = null
  }
  try {
    videoEl.load()
  } catch {
    /* ignore */
  }
}

/**
 * @param {HTMLVideoElement} videoEl
 * @param {string} url
 */
export async function attachPreviewSource(videoEl, url) {
  if (!videoEl || !url) throw new Error('missing video or url')
  detachPreviewSource(videoEl)
  videoEl.preload = 'metadata'

  if (isHlsUrl(url)) {
    const { default: Hls } = await import('hls.js')
    if (Hls.isSupported()) {
      const hls = new Hls({
        enableWorker: true,
        lowLatencyMode: false,
        maxBufferLength: 12,
        maxMaxBufferLength: 24,
        backBufferLength: 0,
      })
      hls.loadSource(url)
      hls.attachMedia(videoEl)
      videoEl[HLS_INSTANCE_KEY] = hls
      return 'hls'
    }
    if (videoEl.canPlayType('application/vnd.apple.mpegurl')) {
      videoEl.src = url
      return 'native-hls'
    }
    throw new Error('hls unsupported')
  }

  videoEl.src = url
  // 卡片模板預設 preload="none"；顯式載入才能取得 duration 並跳到預覽片段。
  videoEl.load()
  return 'progressive'
}

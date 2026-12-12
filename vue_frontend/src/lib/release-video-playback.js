import { stopPreviewForAvid } from './card-hover-preview-session.js'
import { detachPreviewSource } from './media-preview-player.js'

export const RELEASE_VIDEO_PLAYBACK_EVENT = 'nassav:release-video-playback'

function normalizeAvid(avid) {
  return String(avid || '')
    .trim()
    .toUpperCase()
}

function videoSrcReferencesAvid(video, avid) {
  const src = String(video.currentSrc || video.getAttribute('src') || '')
  if (!src) return false
  const upper = src.toUpperCase()
  const encoded = encodeURIComponent(avid)
  return upper.includes(avid) || src.includes(encoded)
}

/**
 * 刪除本機影片前釋放瀏覽器端對該 AVID 串流的所有引用（卡片預覽、詳情播放器、劇院模式等）。
 */
export function releaseVideoPlaybackForAvid(avid, { settleMs = 300 } = {}) {
  const id = normalizeAvid(avid)
  if (!id) return Promise.resolve()

  stopPreviewForAvid(id)

  if (typeof window !== 'undefined') {
    window.dispatchEvent(
      new CustomEvent(RELEASE_VIDEO_PLAYBACK_EVENT, { detail: { avid: id } })
    )
    for (const video of document.querySelectorAll('video')) {
      if (videoSrcReferencesAvid(video, id)) {
        detachPreviewSource(video)
      }
    }
  }

  return new Promise((resolve) => {
    setTimeout(resolve, settleMs)
  })
}

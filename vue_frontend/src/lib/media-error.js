// Normal navigation and explicit media cancellation are not playback failures.
export function shouldReportMediaError(video) {
  if (!video?.isConnected || !video.error || video.error.code === 1) return false
  return Boolean(
    video.getAttribute?.('src') || video.querySelector?.('source[src]')?.getAttribute('src')
  )
}

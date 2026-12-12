// Theater controls must never become a flex sibling of the video host.
export function placeSubtitlePanel(video, holder) {
  const reel = video.closest('.reel-root')
  if (reel) {
    holder.className =
      'mt-4 w-full min-w-0 rounded-lg border border-white/10 bg-secondary p-3 text-primary'
    holder.hidden = true
    reel.append(holder)
    return true
  }
  // Player host/stage classes are also used by inline resource players.
  const overlay = video.closest('.theater-overlay, .quad-theater-overlay, .reel-root')
  if (overlay) {
    const theater =
      video.closest('.theater-video-host, .quad-theater-video-host, .theater-video-stage') ||
      overlay
    holder.className =
      'absolute right-3 top-3 z-40 w-56 max-w-[calc(100%-1.5rem)] rounded-lg border border-white/10 bg-secondary p-3 text-primary shadow-md'
    theater.append(holder)
    return true
  }
  holder.className = 'w-full min-w-0'
  const shell =
    video.closest('.theater-video-stage, .x-detail-player') || video.closest('.theater-video-host')
  const wrapper = shell || video.parentElement
  if (wrapper && (shell || wrapper.children.length === 1)) wrapper.after(holder)
  else video.after(holder)
  return false
}

// The settings sheet is created/destroyed by the preserved host Vue app.
export function syncReelSubtitlePanel(video, holder, reel) {
  const settings = reel.querySelector('[aria-label="播放設定"]')
  const visible = Boolean(settings && video.getAttribute('data-reel-current') === 'true')
  holder.hidden = !visible
  const parent = visible ? settings : reel
  if (holder.parentElement !== parent) parent.append(holder)
}

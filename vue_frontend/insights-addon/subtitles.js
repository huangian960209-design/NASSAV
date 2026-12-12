// Add a shared Vue subtitle panel without remounting the preserved media player.
import { createApp } from 'vue'
import SubtitlePanel from '../src/components/SubtitlePanel.vue'
import { placeSubtitlePanel, syncReelSubtitlePanel } from '../src/lib/subtitle-placement.js'

export function mountSubtitles(video, target) {
  const holder = document.createElement('div')
  holder.dataset.nassavSubtitlePanel = target
  const controlsOnly = placeSubtitlePanel(video, holder)
  const reel = video.closest('.reel-root')
  const syncVisibility = () => {
    if (reel) {
      syncReelSubtitlePanel(video, holder, reel)
      return
    }
    holder.hidden = controlsOnly && video.classList.contains('theater-video--inactive')
  }
  syncVisibility()
  const observer = new MutationObserver(syncVisibility)
  if (reel)
    observer.observe(reel, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['data-reel-current'],
    })
  else if (controlsOnly) observer.observe(video, { attributes: true, attributeFilter: ['class'] })
  const app = createApp(SubtitlePanel, {
    video,
    target,
    controlsOnly,
    horizontalTracks: Boolean(reel),
  })
  app.mount(holder)
  return () => {
    observer.disconnect()
    app.unmount()
    holder.remove()
  }
}

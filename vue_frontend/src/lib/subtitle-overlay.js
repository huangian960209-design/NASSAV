// One visible renderer: DOM for inline playback, native for video-only fullscreen.
const renderers = new WeakMap()
import { getSubtitleEntities, renderEntityText, entityParts } from './subtitle-entities.js'
const originalCueText = new WeakMap()

export function ensureSubtitleOverlay(video) {
  if (!video.parentElement || !video.ownerDocument.defaultView) return null
  if (renderers.has(video)) return renderers.get(video)
  const parent = video.parentElement
  const document = video.ownerDocument
  const previousPosition = parent.style.position
  if (document.defaultView.getComputedStyle(parent).position === 'static')
    parent.style.position = 'relative'
  const overlay = document.createElement('div')
  overlay.className = 'nassav-subtitle-overlay'
  overlay.setAttribute('aria-hidden', 'true')
  const text = document.createElement('span')
  overlay.append(text)
  parent.append(overlay)
  let selected = ''
  let listeners = []
  const sync = () => {
    const native = document.fullscreenElement === video || video.webkitDisplayingFullscreen
    overlay.hidden = Boolean(native)
    overlay.style.left = `${video.offsetLeft + video.clientWidth / 2}px`
    overlay.style.top = `${video.offsetTop + video.clientHeight * 0.9}px`
    overlay.style.width = `${video.clientWidth * 0.78}px`
    overlay.style.fontSize = `${Math.max(12, Math.min(32, video.clientWidth * 0.028))}px`
    const lines = []
    const entitySettings = getSubtitleEntities(video)
    for (const node of video.querySelectorAll('track[data-nassav-subtitle]')) {
      const active = node.dataset.nassavSubtitle === selected
      const mode = active ? (native ? 'showing' : 'hidden') : 'disabled'
      if (node.track.mode !== mode) node.track.mode = mode
      if (active)
        for (const cue of Array.from(node.track.activeCues || [])) {
          if (!originalCueText.has(cue)) originalCueText.set(cue, cue.text)
          const original = originalCueText.get(cue)
          lines.push(original)
          const escape = (value) =>
            value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
          const marked =
            native && entitySettings.mode !== 'off'
              ? entityParts(original, entitySettings.characters, entitySettings.mode, selected)
                  .map((p) =>
                    p.id ? `<c.person-${p.color}>${escape(p.text)}</c>` : escape(p.text)
                  )
                  .join('')
              : original
          if (cue.text !== marked) cue.text = marked
        }
    }
    const entities = getSubtitleEntities(video)
    if (entities.mode !== 'off')
      renderEntityText(text, lines.join('\n'), entities.characters, entities.mode, selected)
    else text.textContent = lines.join('\n')
    if (!native) overlay.hidden = !text.textContent
  }
  const refresh = (language) => {
    selected = language
    for (const [target, event] of listeners) target.removeEventListener('cuechange', event)
    listeners = []
    for (const node of video.querySelectorAll('track[data-nassav-subtitle]')) {
      node.track.addEventListener('cuechange', sync)
      listeners.push([node.track, sync])
      node.addEventListener('load', sync, { once: true })
    }
    sync()
  }
  const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(sync)
  observer?.observe(video)
  for (const event of ['seeked', 'loadedmetadata', 'webkitbeginfullscreen', 'webkitendfullscreen'])
    video.addEventListener(event, sync)
  document.addEventListener('fullscreenchange', sync)
  video.addEventListener('subtitleentitieschange', sync)
  const renderer = {
    refresh,
    destroy() {
      observer?.disconnect()
      for (const [target, event] of listeners) target.removeEventListener('cuechange', event)
      for (const event of [
        'seeked',
        'loadedmetadata',
        'webkitbeginfullscreen',
        'webkitendfullscreen',
      ])
        video.removeEventListener(event, sync)
      document.removeEventListener('fullscreenchange', sync)
      video.removeEventListener('subtitleentitieschange', sync)
      overlay.remove()
      parent.style.position = previousPosition
      renderers.delete(video)
    },
  }
  renderers.set(video, renderer)
  return renderer
}

export function removeSubtitleOverlay(video) {
  renderers.get(video)?.destroy()
}

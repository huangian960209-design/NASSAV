// Shared by the preserved desktop host and source players.
import { ensureSubtitleOverlay, removeSubtitleOverlay } from './subtitle-overlay.js'
export function styleSubtitleCues(track) {
  for (const cue of Array.from(track.cues || [])) {
    cue.size = 78
    cue.position = 50
    cue.positionAlign = 'center'
    cue.align = 'center'
    cue.snapToLines = false
    cue.line = 90
    cue.lineAlign = 'end'
  }
}

const subtitleObservers = new WeakMap()
const subtitleLoads = new WeakMap()
export function releaseSubtitleRendering(video) {
  subtitleLoads.delete(video)
  removeSubtitleOverlay(video)
  subtitleObservers.get(video)?.disconnect()
  subtitleObservers.delete(video)
}
export const subtitleLanguages = [
  { value: 'zh-TW', label: '繁體中文' },
  { value: 'ja', label: '日本語' },
  { value: 'en', label: 'English' },
  { value: 'und', label: '原有字幕' },
]

export function subtitleUrl(target, language, version = '') {
  return `/nassav/api/subtitles/${encodeURIComponent(target)}/${encodeURIComponent(language)}.vtt?v=${encodeURIComponent(version)}`
}

export function installSubtitleTracks(video, target, tracks, selected = '') {
  if (video.setAttribute) video.setAttribute('data-nassav-subtitles', '')
  if (typeof ResizeObserver !== 'undefined' && !subtitleObservers.has(video)) {
    const resize = () =>
      video.style.setProperty(
        '--subtitle-font-size',
        `${Math.max(12, Math.min(32, video.clientWidth * 0.028))}px`
      )
    const observer = new ResizeObserver(resize)
    observer.observe(video)
    subtitleObservers.set(video, observer)
    resize()
  }
  const epoch = {}
  subtitleLoads.set(video, epoch)
  const old = [...video.querySelectorAll('track[data-nassav-subtitle]')]
  for (const node of video.querySelectorAll('track[data-nassav-pending]'))
    if (node.dataset.nassavPending) node.remove()
  if (!tracks.length) for (const node of old) node.remove()
  for (const item of tracks) {
    const node = video.ownerDocument.createElement('track')
    node.kind = 'subtitles'
    node.srclang = item.language
    node.label = item.label
    node.src = subtitleUrl(target, item.language, item.version)
    const previous = old.find((n) => n.dataset.nassavSubtitle === item.language)
    const staged = Boolean(previous && node.addEventListener)
    if (staged) node.dataset.nassavPending = item.language
    else node.dataset.nassavSubtitle = item.language
    video.append(node)
    node.addEventListener?.(
      'load',
      () => {
        if (subtitleLoads.get(video) !== epoch) {
          node.remove()
          return
        }
        styleSubtitleCues(node.track)
        if (staged) {
          const active = previous.track.mode !== 'disabled'
          previous.remove()
          delete node.dataset.nassavPending
          node.dataset.nassavSubtitle = item.language
          ensureSubtitleOverlay(video)?.refresh(active ? item.language : selected)
        }
      },
      { once: true }
    )
    node.addEventListener?.(
      'error',
      () => {
        if (staged) node.remove()
      },
      { once: true }
    )
    node.track.addEventListener?.('cuechange', () => styleSubtitleCues(node.track))
    node.track.mode = staged ? 'hidden' : item.language === selected ? 'showing' : 'disabled'
  }
  for (const node of old)
    if (!tracks.some((t) => t.language === node.dataset.nassavSubtitle)) node.remove()
  ensureSubtitleOverlay(video)?.refresh(selected)
}

export function selectSubtitle(video, selected) {
  for (const node of video.querySelectorAll('track[data-nassav-subtitle]')) {
    node.track.mode = node.dataset.nassavSubtitle === selected ? 'showing' : 'disabled'
    styleSubtitleCues(node.track)
  }
  ensureSubtitleOverlay(video)?.refresh(selected)
}

export function activeSubtitleJob(job) {
  return ['queued', 'running', 'cancelling'].includes(job?.state)
}

export async function subtitleRequest(target, method = 'GET', body, signal, playbackOnly = false) {
  const suffix = method === 'GET' && playbackOnly ? '?playback_only=1' : ''
  return subtitleHttp(
    `/nassav/api/subtitles/${encodeURIComponent(target)}${suffix}`,
    method,
    body,
    signal
  )
}

export async function subtitleModelRequest(method = 'GET', body, signal) {
  return subtitleHttp('/nassav/api/subtitle-models', method, body, signal)
}

export async function subtitleEntityRequest(target, method = 'GET', body, signal) {
  return subtitleHttp(
    `/nassav/api/subtitles/${encodeURIComponent(target)}/entities`,
    method,
    body,
    signal
  )
}

async function subtitleHttp(url, method, body, signal) {
  const token = document.cookie.match(/(?:^|; )csrftoken=([^;]*)/)
  const multipart = body instanceof FormData
  const response = await fetch(url, {
    method,
    credentials: 'same-origin',
    cache: 'no-store',
    signal,
    headers: {
      ...(multipart ? {} : { 'Content-Type': 'application/json' }),
      'X-CSRFToken': token ? decodeURIComponent(token[1]) : '',
    },
    ...(body ? { body: multipart ? body : JSON.stringify(body) } : {}),
  })
  const envelope = await response.json()
  if (!response.ok) throw new Error(envelope.message || '無法讀取字幕，請稍後重試')
  return envelope.data
}

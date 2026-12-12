export function isStandalone(win = window) {
  return win.matchMedia('(display-mode: standalone)').matches || win.navigator.standalone === true
}

export function hasActivePlayback(doc = document) {
  return [...doc.querySelectorAll('video, audio')].some((media) => !media.paused && !media.ended)
}

// A waiting worker activates naturally after every controlled window has closed.
// Reloading the current window would leave other players at risk, so never force activation.
export async function registerPwa(onUpdate, nav = navigator) {
  if (!window.isSecureContext || !('serviceWorker' in nav)) return null
  const registration = await nav.serviceWorker.register('/sw.js', { updateViaCache: 'none' })
  const inspect = () => onUpdate(Boolean(registration.waiting && nav.serviceWorker.controller))
  const watchInstalling = () => {
    registration.installing?.addEventListener('statechange', inspect)
  }
  watchInstalling()
  inspect()
  registration.addEventListener('updatefound', watchInstalling)
  return registration
}

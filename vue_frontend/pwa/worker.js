/* Build-time placeholders: this file is not served directly. */
const PRECACHE = __PRECACHE__
const CACHE = 'nassav-shell-' + __VERSION__
const allowed = new Set(PRECACHE)
__REMOTE_FETCH__

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      .then((cache) =>
        cache.addAll(
          PRECACHE.map((url) => new Request(url, { cache: 'reload', credentials: 'omit' }))
        )
      )
  )
  // Updates wait for all old windows to close. Never interrupt playback with skipWaiting.
})

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key.startsWith('nassav-shell-') && key !== CACHE)
            .map((key) => caches.delete(key))
        )
      )
  )
})

self.addEventListener('fetch', (event) => {
  const request = event.request
  const url = new URL(request.url)
  if (
    url.origin === self.location.origin &&
    url.pathname.startsWith('/nassav/api/') &&
    typeof indexedDB !== 'undefined'
  ) {
    event.respondWith(remoteLibraryFetch(event))
    return
  }
  // Do not intercept media, APIs, credentials, cross-origin requests, or Range requests.
  if (
    request.method !== 'GET' ||
    request.headers.has('range') ||
    url.origin !== self.location.origin
  )
    return
  if (allowed.has(url.pathname) && !url.search) {
    event.respondWith(
      caches.open(CACHE).then(async (cache) => (await cache.match(url.pathname)) || fetch(request))
    )
    return
  }
  const appRoute =
    /^\/(?:$|(?:resources(?:\/(?:actors|genres))?|add|downloads|recommendations|settings)\/?$|(?:actors|genres|resource)\/[^/]+\/?$)/
  if (request.mode === 'navigate' && appRoute.test(url.pathname)) {
    event.respondWith(
      fetch(request).catch(
        async () => (await (await caches.open(CACHE)).match('/index.html')) || Response.error()
      )
    )
  }
})

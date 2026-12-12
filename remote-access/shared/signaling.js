export function signalingOrigin(value) {
  const url = new URL(value)
  if (
    url.protocol !== 'https:' &&
    !(url.protocol === 'http:' && ['127.0.0.1', 'localhost'].includes(url.hostname))
  )
    throw new Error('Signaling requires HTTPS')
  if (url.username || url.password || url.pathname !== '/' || url.search || url.hash)
    throw new Error('Invalid signaling origin')
  return url.origin
}

export async function openSignal({ origin, room, token, onMessage, onClose = () => {}, signal }) {
  const base = signalingOrigin(origin)
  if (!/^[\w-]{43}$/.test(room) || !/^[\w-]{43}$/.test(token))
    throw new Error('Invalid room credentials')
  const socket = new WebSocket(base.replace(/^http/, 'ws') + '/signal/' + room)
  let settled = false
  let ready = false
  let timer
  let heartbeat
  const result = await new Promise((resolve, reject) => {
    const fail = () => {
      if (!settled) {
        settled = true
        reject(new Error('Signaling unavailable'))
      }
      clearTimeout(timer)
      if (!ready) socket.close()
    }
    timer = setTimeout(fail, 15000)
    const abort = () => {
      fail()
      socket.close()
    }
    signal?.addEventListener('abort', abort, { once: true })
    socket.addEventListener('open', () => socket.send(JSON.stringify({ type: 'auth', token })))
    socket.addEventListener('message', (event) => {
      try {
        const data = JSON.parse(event.data)
        if (data.type === 'ready' && !settled) {
          settled = true
          ready = true
          clearTimeout(timer)
          heartbeat = setInterval(() => {
            if (socket.readyState === 1) socket.send('{"type":"ping"}')
          }, 25000)
          signal?.removeEventListener('abort', abort)
          resolve({
            socket,
            peer: data.peer,
            send: (value) => {
              if (socket.readyState !== 1) throw new Error('Signaling disconnected')
              socket.send(JSON.stringify(value))
            },
            close: () => socket.close(),
          })
        } else if (ready) Promise.resolve(onMessage(data)).catch(() => socket.close())
      } catch {
        fail()
        socket.close()
      }
    })
    socket.addEventListener('close', () => {
      clearInterval(heartbeat)
      signal?.removeEventListener('abort', abort)
      fail()
      onClose()
    })
    socket.addEventListener('error', fail)
    if (signal?.aborted) abort()
  })
  return result
}

export async function iceServers(origin, room, token, signal) {
  const controller = new AbortController()
  const abort = () => controller.abort()
  const timer = setTimeout(abort, 15000)
  signal?.addEventListener('abort', abort, { once: true })
  if (signal?.aborted) abort()
  try {
    const result = await fetch(signalingOrigin(origin) + '/ice/' + room, {
      headers: { Authorization: 'Bearer ' + token },
      signal: controller.signal,
      credentials: 'omit',
      cache: 'no-store',
    })
    if (!result.ok) throw new Error('Cannot obtain ICE configuration')
    const data = await result.json()
    if (!Array.isArray(data.iceServers)) throw new Error('Invalid ICE configuration')
    return data.iceServers
  } finally {
    clearTimeout(timer)
    signal?.removeEventListener('abort', abort)
  }
}

export async function localDescription(pc, description, signal) {
  await pc.setLocalDescription(description)
  if (pc.iceGatheringState !== 'complete')
    await new Promise((resolve, reject) => {
      const done = (error) => {
        clearTimeout(timer)
        pc.removeEventListener('icegatheringstatechange', changed)
        signal?.removeEventListener('abort', aborted)
        error ? reject(error) : resolve()
      }
      const changed = () => {
        if (pc.iceGatheringState === 'complete') done()
      }
      const aborted = () => done(new Error('Connection cancelled'))
      // A blocked STUN server must not prevent working LAN candidates from connecting.
      const timer = setTimeout(
        () =>
          done(
            pc.localDescription?.sdp?.includes('a=candidate:')
              ? undefined
              : new Error('ICE gathering timed out')
          ),
        10000
      )
      pc.addEventListener('icegatheringstatechange', changed)
      signal?.addEventListener('abort', aborted, { once: true })
      if (signal?.aborted) aborted()
      else changed()
    })
  return pc.localDescription.sdp
}

import { DataPeer } from '../../../remote-access/shared/data-peer.js'
import { hash, keyId, signProof, verifyProof } from '../../../remote-access/shared/identity.js'
import {
  openSignal,
  iceServers,
  localDescription,
} from '../../../remote-access/shared/signaling.js'
import { apiTransport, installApiTransport } from './api-transport.js'
import { createWebRtcAdapter } from './webrtc-adapter.js'
import { loadProfile, saveProfile, deviceIdentity } from './remote-profile.js'

export async function connectRemote(profile, { identity, signal, onState = () => {} } = {}) {
  identity ||= await deviceIdentity()
  const pc = new RTCPeerConnection({
    iceServers: await iceServers(profile.signaling, profile.room, profile.token, signal),
  })
  const channel = pc.createDataChannel('nassav-api', { ordered: true })
  let signaling
  let challenge
  let offerHash
  let authenticated = false
  let finished = false
  let dataPeer
  let disconnectTimer
  const controller = new AbortController()
  let rejectConnection
  const stop = (error) => {
    if (finished) return
    finished = true
    clearTimeout(timer)
    clearTimeout(disconnectTimer)
    signal?.removeEventListener('abort', abort)
    controller.abort()
    signaling?.close()
    dataPeer?.close()
    pc.close()
    rejectConnection?.(error || new Error('Remote connection closed'))
    onState('disconnected')
  }
  const abort = () => stop(new Error('Connection cancelled'))
  const timer = setTimeout(() => stop(new Error('Connection or pairing timed out')), 90000)
  signal?.addEventListener('abort', abort, { once: true })
  if (signal?.aborted) {
    abort()
    throw new Error('Connection cancelled')
  }
  onState('connecting')
  try {
    return await new Promise((resolve, reject) => {
      rejectConnection = reject
      channel.addEventListener('open', () => {
        if (!authenticated || finished) {
          stop(new Error('Unauthenticated data channel'))
          return
        }
        clearTimeout(timer)
        signal?.removeEventListener('abort', abort)
        dataPeer = new DataPeer(channel)
        dataPeer.disconnect = () => stop()
        dataPeer.connection = pc
        dataPeer.profile = profile
        onState('connected')
        resolve(dataPeer)
      })
      channel.addEventListener('close', () => stop())
      pc.addEventListener('connectionstatechange', () => {
        clearTimeout(disconnectTimer)
        if (pc.connectionState === 'disconnected')
          disconnectTimer = setTimeout(() => stop(new Error('Network changed')), 5000)
        if (['failed', 'closed'].includes(pc.connectionState))
          stop(new Error('Peer connection failed'))
      })
      void openSignal({
        ...profile,
        origin: profile.signaling,
        signal: controller.signal,
        onClose: () => {
          if (!dataPeer) stop(new Error('Signaling disconnected'))
        },
        onMessage: async (message) => {
          try {
            if (message.type === 'offline') throw new Error('Host is offline')
            if (message.type !== 'signal') return
            const payload = message.data
            if (payload?.type === 'challenge') {
              if (challenge) throw new Error('Repeated challenge')
              challenge = payload.challenge
              if (challenge.room !== profile.room || challenge.peer !== signaling.peer)
                throw new Error('Invalid host challenge')
              const sdp = await localDescription(pc, await pc.createOffer(), controller.signal)
              offerHash = await hash(sdp)
              const proof = await signProof(identity, {
                ...challenge,
                kind: 'offer',
                device: await keyId(identity.publicKey),
                sdp,
                invite: profile.invite || '',
              })
              signaling.send({ data: { type: 'offer', proof } })
              onState(profile.invite ? 'awaiting-approval' : 'authenticating')
            } else if (payload?.type === 'answer') {
              const proof = payload.proof
              if (
                !challenge ||
                authenticated ||
                ['room', 'peer', 'nonce', 'expires'].some((key) => proof[key] !== challenge[key]) ||
                proof.kind !== 'answer' ||
                proof.offerHash !== offerHash ||
                proof.device !== (await keyId(identity.publicKey)) ||
                !(await verifyProof(proof, profile.publicKey))
              )
                throw new Error('Host signature verification failed')
              authenticated = true
              if (!/^[\w-]{43}$/.test(proof.signalToken))
                throw new Error('Invalid device signaling token')
              profile = { ...profile, token: proof.signalToken, invite: undefined }
              await pc.setRemoteDescription({ type: 'answer', sdp: proof.sdp })
            } else if (payload?.type === 'error') throw new Error('Host rejected the connection')
          } catch (error) {
            stop(error)
          }
        },
      })
        .then((connection) => {
          if (finished) connection.close()
          else signaling = connection
        })
        .catch(stop)
    })
  } catch (error) {
    stop(error)
    throw error
  }
}

let current = null
let connecting = null
let profile = null
let mode = 'local'
let bridgeInstalled = false
export const isRemoteMode = () => mode !== 'local'

export async function getRemotePeer() {
  if (current && !current.closed) return current
  if (!profile) throw new Error('Remote profile unavailable')
  if (!connecting)
    connecting = connectRemote(profile)
      .then(async (peer) => {
        current = peer
        profile = peer.profile
        await saveProfile(profile)
        return peer
      })
      .finally(() => {
        connecting = null
      })
  return connecting
}

function installWorkerBridge() {
  if (bridgeInstalled || typeof navigator === 'undefined' || !navigator.serviceWorker) return
  bridgeInstalled = true
  navigator.serviceWorker.addEventListener('message', (event) => {
    if (
      event.source !== navigator.serviceWorker.controller ||
      event.data?.type !== 'nassav:remote:request' ||
      !event.ports[0]
    )
      return
    const port = event.ports[0]
    const controller = new AbortController()
    port.onmessage = (message) => {
      if (message.data?.cancel) controller.abort()
    }
    const request = event.data.request
    const forward = async () => {
      const peer = await getRemotePeer()
      try {
        return await peer.request(request, { signal: controller.signal, timeout: 30000 })
      } catch (error) {
        if (!peer.closed || controller.signal.aborted || !['GET', 'HEAD'].includes(request.method))
          throw error
        return (await getRemotePeer()).request(request, {
          signal: controller.signal,
          timeout: 30000,
        })
      }
    }
    void forward()
      .then(
        (result) => port.postMessage({ result }),
        () => port.postMessage({ error: true })
      )
      .finally(() => port.close())
  })
}

export async function initializeRemoteAccess(client) {
  installApiTransport(client)
  // Select remote before connecting. A failed peer must never leak API calls to Pages.
  apiTransport.use({
    name: 'initializing',
    request() {
      throw new Error('Remote configuration unavailable')
    },
  })
  mode = 'checking'
  profile = await loadProfile()
  if (!profile) {
    mode = 'local'
    apiTransport.useHttp()
    return
  }
  mode = 'remote'
  apiTransport.use(createWebRtcAdapter(getRemotePeer))
  installWorkerBridge()
}

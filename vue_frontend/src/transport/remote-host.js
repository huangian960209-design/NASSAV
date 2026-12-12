import { DataPeer } from '../../../remote-access/shared/data-peer.js'
import { summarizePeerStats } from './remote-diagnostics.js'
import {
  openSignal,
  iceServers,
  localDescription,
} from '../../../remote-access/shared/signaling.js'

export function localControl(token) {
  return async (route, body, signal) => {
    const result = await fetch('/control/' + route, {
      method: body === undefined ? 'GET' : 'POST',
      headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal,
      credentials: 'omit',
      cache: 'no-store',
    })
    const data = await result.json()
    if (!result.ok) throw new Error(data.error || 'Local agent unavailable')
    return data
  }
}

export async function startRemoteHost(control, { onState = () => {} } = {}) {
  const config = await control('config')
  const room = await control('room', {})
  const peers = new Map()
  const connectionCounts = new Map()
  const controller = new AbortController()
  let signaling
  let closed = false
  const disconnect = (peer) => {
    const entry = peers.get(peer)
    if (!entry) return
    peers.delete(peer)
    if (entry.handshakeTimer) clearTimeout(entry.handshakeTimer)
    entry.controller.abort()
    entry.rpc?.close()
    entry.pc?.close()
    if (entry.session) void control('disconnect', { session: entry.session }).catch(() => {})
  }
  const stop = () => {
    if (closed) return
    closed = true
    controller.abort()
    signaling?.close()
    for (const peer of peers.keys()) disconnect(peer)
    onState('disconnected')
  }
  const accept = async (authorization) => {
    const entry = peers.get(authorization.peer)
    if (!entry) throw new Error('Device disconnected')
    entry.session = authorization.session
    entry.device = authorization.device
    connectionCounts.set(entry.device, (connectionCounts.get(entry.device) || 0) + 1)
    const pc = (entry.pc = new RTCPeerConnection({
      iceServers: await iceServers(
        config.signaling,
        room.room,
        room.hostToken,
        entry.controller.signal
      ),
    }))
    pc.addEventListener('datachannel', (event) => {
      const channel = event.channel
      if (
        channel.label !== 'nassav-api' ||
        !channel.ordered ||
        channel.maxRetransmits != null ||
        channel.maxPacketLifeTime != null ||
        entry.rpc
      ) {
        channel.close()
        return
      }
      const ready = () => {
        entry.rpc = new DataPeer(channel, (request, signal) =>
          control('request', { session: entry.session, request }, signal)
        )
      }
      if (channel.readyState === 'open') ready()
      else channel.addEventListener('open', ready, { once: true })
      channel.addEventListener('close', () => disconnect(authorization.peer))
    })
    pc.addEventListener('connectionstatechange', () => {
      if (['failed', 'closed'].includes(pc.connectionState)) disconnect(authorization.peer)
    })
    await pc.setRemoteDescription({ type: 'offer', sdp: authorization.sdp })
    const sdp = await localDescription(pc, await pc.createAnswer(), entry.controller.signal)
    const proof = await control('answer', { session: entry.session, sdp })
    signaling.send({ peer: authorization.peer, data: { type: 'answer', proof } })
  }
  try {
    signaling = await openSignal({
      origin: config.signaling,
      room: room.room,
      token: room.hostToken,
      signal: controller.signal,
      onClose: stop,
      onMessage: async (message) => {
        try {
          if (message.type === 'join') {
            if (peers.size >= 4 || peers.has(message.peer)) return
            const entry = {
              controller: new AbortController(),
              handshakeTimer: setTimeout(() => disconnect(message.peer), 65000),
            }
            peers.set(message.peer, entry)
            const challenge = await control('challenge', { peer: message.peer })
            signaling.send({ peer: message.peer, data: { type: 'challenge', challenge } })
          } else if (message.type === 'leave') disconnect(message.peer)
          else if (message.type === 'signal' && message.data?.type === 'offer') {
            if (
              !peers.has(message.peer) ||
              message.data.proof?.peer !== message.peer ||
              peers.get(message.peer).offerReceived
            )
              throw new Error('Unexpected peer offer')
            const peerEntry = peers.get(message.peer)
            peerEntry.offerReceived = true
            if (peerEntry.handshakeTimer) {
              clearTimeout(peerEntry.handshakeTimer)
              peerEntry.handshakeTimer = null
            }
            const result = await control('offer', message.data.proof)
            if (result.session) await accept(result)
          }
        } catch {
          try {
            signaling.send({ peer: message.peer, data: { type: 'error' } })
          } catch {
            /* closed */
          }
          disconnect(message.peer)
        }
      },
    })
    onState('connected')
    return {
      stop,
      async diagnostics() {
        const rows = []
        for (const [peer, entry] of peers) {
          if (!entry.pc) continue
          try {
            const stats = summarizePeerStats(await entry.pc.getStats(), entry.stats)
            entry.stats = stats
            rows.push({
              peer,
              device: entry.device,
              connectionState: entry.pc.connectionState,
              iceState: entry.pc.iceConnectionState,
              dataChannelState: entry.rpc?.channel.readyState || '尚未建立',
              reconnects: Math.max(0, (connectionCounts.get(entry.device) || 1) - 1),
              ...stats,
            })
          } catch {
            rows.push({
              peer,
              device: entry.device,
              connectionState: entry.pc.connectionState,
              error: '無法取得此連線的統計資料',
            })
          }
        }
        return {
          timestamp: Date.now(),
          peers: rows,
          natType: '未檢測：ICE 候選類型不足以判定完整 NAT 類型',
          billing: '沒有帳單資料，不顯示精確 TURN 費用',
        }
      },
      async approve(pending, name) {
        await accept(await control('approve', { pending, name }))
      },
      async revoke(device) {
        await control('revoke', { device })
        for (const [peer, entry] of peers) if (entry.device === device) disconnect(peer)
      },
    }
  } catch (error) {
    stop()
    throw error
  }
}

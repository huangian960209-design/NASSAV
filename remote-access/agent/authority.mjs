import { hash, keyId, randomToken, signProof, verifyProof } from '../shared/identity.js'

export class DeviceAuthority {
  constructor({ identity, devices = {}, save = async () => {}, now = Date.now }) {
    this.identity = identity
    this.devices = devices
    this.save = save
    this.now = now
    this.challenges = new Map()
    this.pending = new Map()
    this.sessions = new Map()
    this.invite = null
  }

  prune() {
    const now = this.now()
    for (const map of [this.challenges, this.pending, this.sessions]) {
      for (const [id, entry] of map) if (entry.expires < now) map.delete(id)
    }
  }

  createInvite() {
    this.invite = { token: randomToken(), expires: this.now() + 300000 }
    return this.invite
  }

  challenge(room, peer) {
    this.prune()
    if (
      this.challenges.size >= 8 ||
      typeof room !== 'string' ||
      typeof peer !== 'string' ||
      !/^[\w-]{1,100}$/.test(room) ||
      !/^[\w-]{1,100}$/.test(peer)
    )
      throw new Error('Connection limit')
    const challenge = { room, peer, nonce: randomToken(), expires: this.now() + 60000 }
    this.challenges.set(challenge.nonce, challenge)
    return challenge
  }

  async offer(proof) {
    this.prune()
    const challenge = this.challenges.get(proof.nonce)
    this.challenges.delete(proof.nonce) // Consume before asynchronous signature verification.
    if (
      !challenge ||
      proof.kind !== 'offer' ||
      ['room', 'peer', 'expires'].some((k) => proof[k] !== challenge[k]) ||
      !(await verifyProof(proof, proof.publicKey, this.now()))
    )
      throw new Error('Invalid or expired device proof')
    const device = await keyId(proof.publicKey)
    if (proof.device !== device) throw new Error('Device key mismatch')
    const entry = { proof, device, expires: this.now() + 60000, offerHash: await hash(proof.sdp) }
    if (this.devices[device]) return this.authorize(entry)
    if (
      !this.invite ||
      this.invite.expires < this.now() ||
      proof.invite !== this.invite.token ||
      this.pending.size >= 4
    )
      throw new Error('Pairing invitation required')
    this.invite = null
    const pending = randomToken()
    this.pending.set(pending, entry)
    return { pending, device }
  }

  async approve(pending, name) {
    this.prune()
    const entry = this.pending.get(pending)
    if (!entry) throw new Error('Pairing request expired')
    this.pending.delete(pending)
    if (Object.keys(this.devices).length >= 16) throw new Error('Device limit')
    this.devices[entry.device] = {
      publicKey: entry.proof.publicKey,
      name: String(name || '遠端裝置').slice(0, 80),
      pairedAt: this.now(),
    }
    try {
      await this.save(this.devices)
    } catch (error) {
      delete this.devices[entry.device]
      throw error
    }
    return this.authorize(entry)
  }

  authorize(entry) {
    this.prune()
    if (this.sessions.size >= 8) throw new Error('Connection limit')
    const session = randomToken()
    this.sessions.set(session, { ...entry, expires: this.now() + 12 * 3600000 })
    return { session, device: entry.device, peer: entry.proof.peer, sdp: entry.proof.sdp }
  }

  requireSession(session) {
    this.prune()
    const entry = this.sessions.get(session)
    if (!entry || !this.devices[entry.device]) throw new Error('Device access revoked or expired')
    return entry
  }

  async answer(session, sdp, signalToken = '') {
    const entry = this.requireSession(session)
    return signProof(this.identity, {
      ...entry.proof,
      kind: 'answer',
      invite: '',
      sdp,
      offerHash: entry.offerHash,
      signalToken,
    })
  }

  async revoke(device) {
    const previous = this.devices[device]
    delete this.devices[device]
    try {
      await this.save(this.devices)
    } catch (error) {
      if (previous) this.devices[device] = previous
      throw error
    }
    for (const [id, entry] of this.sessions) if (entry.device === device) this.sessions.delete(id)
    for (const [id, entry] of this.pending) if (entry.device === device) this.pending.delete(id)
  }

  disconnect(session) {
    this.sessions.delete(session)
  }

  state() {
    this.prune()
    return {
      devices: Object.entries(this.devices).map(([id, entry]) => ({
        id,
        name: entry.name,
        pairedAt: entry.pairedAt,
      })),
      pending: [...this.pending].map(([id, entry]) => ({
        id,
        device: entry.device,
        peer: entry.proof.peer,
        expires: entry.expires,
      })),
    }
  }
}

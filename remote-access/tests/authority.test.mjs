import assert from 'node:assert/strict'
import { test } from 'node:test'
import { DeviceAuthority } from '../agent/authority.mjs'
import { createIdentity, keyId, signProof, verifyProof, randomToken } from '../shared/identity.js'

async function setup() {
  const host = await createIdentity()
  const device = await createIdentity()
  let now = Date.now()
  const authority = new DeviceAuthority({ identity: host, now: () => now })
  const room = randomToken()
  const offer = async (invite = '', identity = device) =>
    signProof(identity, {
      ...authority.challenge(room, randomToken()),
      kind: 'offer',
      device: await keyId(identity.publicKey),
      sdp: 'v=0\r\na=fingerprint:sha-256 TEST\r\n',
      invite,
    })
  return {
    host,
    device,
    authority,
    offer,
    advance: (delta) => {
      now += delta
    },
  }
}

test('pairing requires possession, one-time invitation and explicit approval; SDP and host are bound', async () => {
  const { authority, offer, host, device } = await setup()
  await assert.rejects(authority.offer(await offer()), /invitation/)
  const invitation = authority.createInvite()
  const proof = await offer(invitation.token)
  const pending = await authority.offer(proof)
  assert.ok(pending.pending)
  assert.equal(authority.sessions.size, 0)
  await assert.rejects(authority.offer(proof), /expired/)
  await assert.rejects(authority.offer(await offer(invitation.token)), /invitation/)
  const allowed = await authority.approve(pending.pending, 'phone')
  const answer = await authority.answer(allowed.session, 'v=0\r\na=fingerprint:sha-256 HOST\r\n')
  assert.ok(await verifyProof(answer, host.publicKey))
  assert.equal(
    await verifyProof({ ...answer, sdp: 'v=0\r\na=fingerprint:evil' }, host.publicKey),
    false
  )
  assert.equal(await verifyProof(answer, device.publicKey), false)
  assert.ok((await authority.offer(await offer())).session)
  await authority.revoke(allowed.device)
  assert.throws(() => authority.requireSession(allowed.session), /revoked/)
  await assert.rejects(authority.offer(await offer()), /invitation/)
})

test('expired invitation/challenge, changed routing, forged signatures and concurrent replay are rejected', async () => {
  const { authority, offer, advance } = await setup()
  const invite = authority.createInvite()
  let proof = await offer(invite.token)
  await assert.rejects(authority.offer({ ...proof, peer: randomToken() }), /Invalid/)
  proof = await offer(invite.token)
  await assert.rejects(authority.offer({ ...proof, sdp: 'forged' }), /Invalid/)
  proof = await offer(invite.token)
  const results = await Promise.allSettled([authority.offer(proof), authority.offer(proof)])
  assert.equal(results.filter((r) => r.status === 'fulfilled').length, 1)
  advance(61000)
  await assert.rejects(
    authority.approve(results.find((r) => r.status === 'fulfilled').value.pending),
    /expired/
  )
  advance(300000)
  await assert.rejects(authority.offer(await offer(invite.token)), /invitation/)
})

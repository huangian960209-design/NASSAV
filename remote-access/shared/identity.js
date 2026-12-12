const encoder = new TextEncoder()

export function encode(bytes) {
  return btoa(String.fromCharCode(...new Uint8Array(bytes)))
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replace(/=+$/, '')
}

export function decode(value) {
  if (typeof value !== 'string' || !/^[\w-]+$/.test(value) || value.length > 200000)
    throw new Error('Invalid encoding')
  return Uint8Array.from(atob(value.replaceAll('-', '+').replaceAll('_', '/')), (c) =>
    c.charCodeAt(0)
  )
}

export const randomToken = () => encode(crypto.getRandomValues(new Uint8Array(32)))
export const hash = async (text) =>
  encode(await crypto.subtle.digest('SHA-256', encoder.encode(text)))

export function publicKey(jwk) {
  if (
    jwk?.kty !== 'EC' ||
    jwk.crv !== 'P-256' ||
    !/^[\w-]{43}$/.test(jwk.x) ||
    !/^[\w-]{43}$/.test(jwk.y) ||
    jwk.d
  ) {
    throw new Error('Invalid public key')
  }
  return { kty: 'EC', crv: 'P-256', x: jwk.x, y: jwk.y }
}

export const keyId = (jwk) => hash(JSON.stringify(publicKey(jwk)))

export async function createIdentity(extractable = false) {
  const keys = await crypto.subtle.generateKey(
    { name: 'ECDSA', namedCurve: 'P-256' },
    extractable,
    ['sign', 'verify']
  )
  return {
    privateKey: keys.privateKey,
    publicKey: publicKey(await crypto.subtle.exportKey('jwk', keys.publicKey)),
  }
}

// Fixed fields bind the complete SDP (including its DTLS fingerprint) to one challenge.
function transcript(proof) {
  if (
    !['offer', 'answer'].includes(proof.kind) ||
    typeof proof.sdp !== 'string' ||
    proof.sdp.length > 65536 ||
    !Number.isSafeInteger(proof.expires) ||
    [proof.room, proof.peer, proof.nonce, proof.device].some(
      (v) => typeof v !== 'string' || !/^[\w-]{1,100}$/.test(v)
    )
  ) {
    throw new Error('Invalid proof')
  }
  return encoder.encode(
    JSON.stringify([
      1,
      proof.kind,
      proof.room,
      proof.peer,
      proof.nonce,
      proof.expires,
      proof.device,
      proof.sdp,
      proof.invite || '',
      proof.offerHash || '',
      proof.signalToken || '',
    ])
  )
}

export async function signProof(identity, proof) {
  return {
    ...proof,
    publicKey: identity.publicKey,
    signature: encode(
      await crypto.subtle.sign(
        { name: 'ECDSA', hash: 'SHA-256' },
        identity.privateKey,
        transcript(proof)
      )
    ),
  }
}

export async function verifyProof(proof, pinnedKey, now = Date.now()) {
  try {
    if (proof.expires < now || proof.expires > now + 120000) return false
    const key = await crypto.subtle.importKey(
      'jwk',
      publicKey(pinnedKey),
      { name: 'ECDSA', namedCurve: 'P-256' },
      false,
      ['verify']
    )
    return await crypto.subtle.verify(
      { name: 'ECDSA', hash: 'SHA-256' },
      key,
      decode(proof.signature),
      transcript(proof)
    )
  } catch {
    return false
  }
}

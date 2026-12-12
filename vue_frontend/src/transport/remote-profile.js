import { createIdentity, publicKey } from '../../../remote-access/shared/identity.js'
import { signalingOrigin } from '../../../remote-access/shared/signaling.js'

async function database() {
  if (typeof indexedDB === 'undefined') return null
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('nassav-remote', 1)
    request.onupgradeneeded = () => request.result.createObjectStore('settings')
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(new Error('Cannot open remote device storage'))
  })
}

async function access(key, value, remove = false) {
  const db = await database()
  if (!db) return null
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(
        'settings',
        value === undefined && !remove ? 'readonly' : 'readwrite'
      )
      const store = tx.objectStore('settings')
      const request = remove
        ? store.delete(key)
        : value === undefined
          ? store.get(key)
          : store.put(value, key)
      tx.oncomplete = () => resolve(request.result ?? null)
      tx.onerror = tx.onabort = () => reject(new Error('Cannot save remote device configuration'))
    })
  } finally {
    db.close()
  }
}

export function validateProfile(value) {
  if (
    !value ||
    !/^[\w-]{43}$/.test(value.room) ||
    !/^[\w-]{43}$/.test(value.token) ||
    (value.invite != null && !/^[\w-]{43}$/.test(value.invite))
  )
    throw new Error('Invalid pairing link')
  return {
    signaling: signalingOrigin(value.signaling),
    room: value.room,
    token: value.token,
    publicKey: publicKey(value.publicKey),
    ...(value.invite ? { invite: value.invite } : {}),
  }
}

export const loadProfile = async () => {
  const profile = await access('profile')
  return profile ? validateProfile(profile) : null
}
export const saveProfile = async (profile) => {
  const validated = validateProfile(profile)
  delete validated.invite
  await access('profile', validated)
}
export const forgetProfile = () => access('profile', undefined, true)
export async function deviceIdentity() {
  let identity = await access('identity')
  if (!identity) {
    identity = await createIdentity()
    await access('identity', identity)
  }
  return identity
}

import assert from 'node:assert/strict'
import { test } from 'node:test'
import axios from 'axios'
import { createPinia, setActivePinia } from 'pinia'

let authenticated = false
let setupRequired = false
let currentUsername = null
let rejectNextProtectedRequest = false
const requests = []

function response(config, status, data) {
  return {
    config,
    status,
    statusText: status === 200 ? 'OK' : 'Unauthorized',
    headers: {},
    data: { code: status, message: status === 200 ? 'success' : '请先登录', data },
  }
}

axios.defaults.adapter = async (config) => {
  requests.push(config)
  if (config.url === '/auth/session') {
    return response(config, 200, {
      authenticated,
      username: authenticated ? currentUsername : null,
      setup_required: authenticated ? false : setupRequired,
      profiles: setupRequired
        ? []
        : [{ id: 1, username: currentUsername || 'alice', avatar_color: 'coral' }],
    })
  }
  if (config.url === '/auth/setup') {
    const body = typeof config.data === 'string' ? JSON.parse(config.data) : config.data
    authenticated = true
    setupRequired = false
    currentUsername = body.username
    return response(config, 200, {
      authenticated: true,
      username: currentUsername,
      setup_required: false,
      profiles: [{ id: 1, username: currentUsername, avatar_color: body.avatar_color || 'coral' }],
    })
  }
  if (config.url === '/auth/login') {
    const body = typeof config.data === 'string' ? JSON.parse(config.data) : config.data
    authenticated = true
    currentUsername = body.username || 'nassav'
    return response(config, 200, {
      authenticated: true,
      username: currentUsername,
      setup_required: false,
      profiles: [{ id: 1, username: currentUsername, avatar_color: 'coral' }],
    })
  }
  if (config.url === '/auth/logout') {
    authenticated = false
    currentUsername = null
    return response(config, 200, {
      authenticated: false,
      setup_required: setupRequired,
      profiles: setupRequired ? [] : [{ id: 1, username: 'alice', avatar_color: 'coral' }],
    })
  }
  if (config.url === '/setting' && rejectNextProtectedRequest) {
    rejectNextProtectedRequest = false
    throw new axios.AxiosError(
      'Unauthorized',
      'ERR_BAD_RESPONSE',
      config,
      null,
      response(config, 401, null)
    )
  }
  throw new Error(`Unexpected request ${config.url}`)
}

const { useSessionStore } = await import('../src/stores/session.js')
const { settingsApi } = await import('../src/api/index.js')

test('first-time setup creates custom username and authenticates session', async () => {
  authenticated = false
  setupRequired = true
  currentUsername = null
  setActivePinia(createPinia())
  const session = useSessionStore()
  await session.initialize()
  assert.equal(session.status, 'anonymous')
  assert.equal(session.setupRequired, true)

  await session.setupAccount('alice', 'secret-pass-123', 'blue')
  assert.equal(session.status, 'authenticated')
  assert.equal(session.username, 'alice')
  assert.equal(session.setupRequired, false)
  assert.deepEqual(session.profiles, [{ id: 1, username: 'alice', avatar_color: 'blue' }])
})

test('login, expiry and logout update the session gate', async () => {
  authenticated = false
  setupRequired = false
  currentUsername = null
  setActivePinia(createPinia())
  const session = useSessionStore()
  await session.initialize()
  assert.equal(session.status, 'anonymous')
  assert.equal(session.setupRequired, false)
  await session.signIn('nassav', 'test-only-password')
  assert.equal(session.status, 'authenticated')
  assert.equal(session.username, 'nassav')
  rejectNextProtectedRequest = true
  await assert.rejects(settingsApi.get())
  assert.equal(session.status, 'anonymous')
  await session.signIn('nassav', 'test-only-password')
  await session.signOut()
  assert.equal(session.status, 'anonymous')
  assert.equal(session.username, null)
  assert.ok(requests.every((request) => request.withCredentials === true))
  assert.ok(requests.every((request) => request.withXSRFToken === true))
})

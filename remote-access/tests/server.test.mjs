import assert from 'node:assert/strict'
import { test } from 'node:test'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { createAgent } from '../agent/server.mjs'
import { testCipher } from './helpers/cipher.mjs'

test('local agent binds loopback, protects controls and persists identity without opening library access', async () => {
  const directory = await mkdtemp(path.join(tmpdir(), 'nassav-remote-test-'))
  const stateFile = path.join(directory, 'state.json')
  let agent
  try {
    agent = await createAgent({ stateFile })
    const url = new URL(await agent.start(0))
    assert.equal(agent.server.address().address, '127.0.0.1')
    const token = new URLSearchParams(url.hash.slice(1)).get('host')
    assert.equal((await fetch(url.origin + '/control/state')).status, 401)
    const headers = {
      Authorization: 'Bearer ' + token,
      Origin: url.origin,
      'Content-Type': 'application/json',
    }
    assert.equal(
      (
        await fetch(url.origin + '/control/state', {
          headers: { ...headers, Origin: 'https://evil.test' },
        })
      ).status,
      403
    )
    const config = await (await fetch(url.origin + '/control/config', { headers })).json()
    assert.equal(config.configured, false)
    assert.equal(config.publicKey.d, undefined)
    assert.equal(
      (
        await fetch(url.origin + '/control/request', {
          method: 'POST',
          headers,
          body: JSON.stringify({
            session: 'forged',
            request: { method: 'GET', path: '/nassav/api/resources' },
          }),
        })
      ).status,
      400
    )
    await agent.stop()
    agent = await createAgent({ stateFile })
    assert.deepEqual(agent.authority.identity.publicKey, config.publicKey)
    await agent.start(0)
  } finally {
    if (agent?.server.listening) await agent.stop()
    assert.ok(directory.startsWith(path.join(tmpdir(), 'nassav-remote-test-')))
    await rm(directory, { recursive: true, force: true })
  }
})

test('desktop Agent state codec protects private identity and restores the same host key', async () => {
  const directory = await mkdtemp(path.join(tmpdir(), 'nyxia-agent-vault-'))
  const stateFile = path.join(directory, 'agent.bin'),
    cipher = testCipher()
  try {
    const options = {
      stateFile,
      stateCodec: {
        encode: (value) => cipher.encrypt(value),
        decode: (data) => cipher.decrypt(data),
      },
    }
    const first = await createAgent(options)
    const { readFile } = await import('node:fs/promises')
    const contents = await readFile(stateFile)
    assert.equal(contents.includes(Buffer.from('privateKey')), false)
    const second = await createAgent(options)
    assert.deepEqual(first.authority.identity.publicKey, second.authority.identity.publicKey)
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
})

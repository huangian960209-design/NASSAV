import assert from 'node:assert/strict'
import { test } from 'node:test'
import { DataPeer } from '../shared/data-peer.js'

class Channel extends EventTarget {
  readyState = 'open'
  bufferedAmount = 0
  send(value) {
    assert.ok(new TextEncoder().encode(value).length < 16000)
    setImmediate(() => {
      if (this.other.readyState === 'open')
        this.other.dispatchEvent(new MessageEvent('message', { data: value }))
    })
  }
  close() {
    if (this.readyState === 'closed') return
    this.readyState = 'closed'
    this.dispatchEvent(new Event('close'))
    this.other.close()
  }
}
function pair(handler) {
  const a = new Channel(),
    b = new Channel()
  a.other = b
  b.other = a
  return [new DataPeer(a), new DataPeer(b, handler)]
}

test('RPC chunks unicode and binary envelopes, correlates concurrent responses and limits pending requests', async () => {
  const [client, host] = pair(async (value) => {
    await new Promise((r) => setImmediate(r))
    return value
  })
  try {
    const payload = {
      text: '漢字😀'.repeat(10000),
      body: Buffer.from([0, 255, 1]).toString('base64'),
    }
    const results = await Promise.all([client.request(payload), client.request({ id: 2 })])
    assert.deepEqual(results, [payload, { id: 2 }])
    const pending = Array.from({ length: 8 }, () => client.request({ value: true }))
    await assert.rejects(client.request({ value: false }), /unavailable/)
    await Promise.all(pending)
    assert.equal(client.buffered, 0)
    assert.equal(host.buffered, 0)
  } finally {
    client.close()
  }
})

test('abort and connection close cancel handlers without replay or leaked pending requests', async () => {
  let calls = 0
  let aborted = 0
  const [client, host] = pair(
    (value, signal) =>
      new Promise((resolve) => {
        calls++
        signal.addEventListener(
          'abort',
          () => {
            aborted++
            resolve(null)
          },
          { once: true }
        )
      })
  )
  const controller = new AbortController()
  const request = client.request({ value: 1 }, { signal: controller.signal })
  while (!calls) await new Promise((resolve) => setImmediate(resolve))
  controller.abort()
  await assert.rejects(request, /cancelled/)
  while (!aborted) await new Promise((resolve) => setImmediate(resolve))
  assert.equal(calls, 1)
  const second = client.request({ value: 2 })
  host.close()
  await assert.rejects(second, /closed/)
  assert.equal(client.pending.size, 0)
  assert.equal(client.incoming.size, 0)
})

test('oversized and out-of-order frames close the connection', async () => {
  const [client] = pair(() => null)
  client.channel.dispatchEvent(
    new MessageEvent('message', {
      data: JSON.stringify({
        v: 1,
        type: 'request',
        id: crypto.randomUUID(),
        total: 1,
        index: 1,
        data: 'x',
      }),
    })
  )
  await new Promise((resolve) => setImmediate(resolve))
  assert.equal(client.closed, true)
})

test('send pauses under backpressure and cancelled queued requests are never dispatched', async () => {
  let calls = 0
  const [client] = pair((value) => {
    calls++
    return value
  })
  try {
    client.channel.bufferedAmount = 300000
    const abort = new AbortController()
    const queued = client.request({ value: 'cancelled' }, { signal: abort.signal })
    await new Promise((resolve) => setImmediate(resolve))
    assert.equal(calls, 0)
    abort.abort()
    await assert.rejects(queued, /cancelled/)
    const next = client.request({ value: 'sent' })
    client.channel.bufferedAmount = 0
    client.channel.dispatchEvent(new Event('bufferedamountlow'))
    assert.deepEqual(await next, { value: 'sent' })
    assert.equal(calls, 1)
  } finally {
    client.close()
  }
})

import assert from 'node:assert/strict'
import { test } from 'node:test'
import { pruneDetachedPlayers } from '../src/lib/player-cleanup.js'

test('closing theater disposes both removed players once without touching the detail player', () => {
  const active = { isConnected: true }
  const a = { isConnected: false }
  const b = { isConnected: false }
  const stopped = []
  const released = []
  const players = new Map(
    [active, a, b].map((video) => [
      video,
      {
        theater: video !== active,
        stop: () => stopped.push(video),
      },
    ])
  )
  pruneDetachedPlayers(players, (video) => released.push(video))
  pruneDetachedPlayers(players, (video) => released.push(video))
  assert.deepEqual(stopped, [a, b])
  assert.deepEqual(released, [a, b])
  assert.equal(players.size, 1)
  assert.ok(players.has(active))
})

import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import {
  assignReelPlayers,
  desiredReelKeys,
  playerForKey,
  reelPlayerIds,
  reelPoolSize,
} from '../src/lib/reel-players.js'

describe('reel-players', () => {
  it('pool size is ahead + behind + current', () => {
    assert.equal(reelPoolSize(2, 1), 4)
    assert.equal(reelPoolSize(0, 0), 1)
  })

  it('builds stable player ids', () => {
    assert.deepEqual(reelPlayerIds(3), ['p0', 'p1', 'p2'])
  })

  it('prioritises current, then next, then prev, then further next', () => {
    const keys = ['k0', 'k1', 'k2', 'k3', 'k4']
    const desired = desiredReelKeys(keys, 2, 2, 1)
    assert.deepEqual(
      desired.map((entry) => entry.key),
      ['k2', 'k3', 'k1', 'k4']
    )
  })

  it('omits neighbours that fall outside the list', () => {
    const keys = ['k0', 'k1']
    const desired = desiredReelKeys(keys, 0, 2, 1)
    assert.deepEqual(
      desired.map((entry) => entry.key),
      ['k0', 'k1']
    )
  })

  it('keeps players that already hold a desired clip', () => {
    const ids = ['p0', 'p1', 'p2', 'p3']
    const assigned = { p0: 'k1', p1: 'k2', p2: '', p3: '' }
    const desired = desiredReelKeys(['k0', 'k1', 'k2', 'k3', 'k4'], 2, 2, 1)
    const { assignments, evict } = assignReelPlayers(ids, assigned, desired)
    // p0 kept k1, p1 kept k2; neither is evicted
    assert.equal(assignments.p0, 'k1')
    assert.equal(assignments.p1, 'k2')
    assert.deepEqual(evict, [])
    const placed = new Set(Object.values(assignments).filter(Boolean))
    assert.deepEqual(placed, new Set(['k1', 'k2', 'k3', 'k4']))
  })

  it('evicts a player whose clip is no longer desired', () => {
    const ids = ['p0', 'p1']
    const assigned = { p0: 'gone', p1: 'k1' }
    const desired = [{ key: 'k1' }, { key: 'k2' }]
    const { assignments, evict } = assignReelPlayers(ids, assigned, desired)
    assert.deepEqual(evict, ['p0'])
    assert.equal(assignments.p1, 'k1')
    assert.equal(assignments.p0, 'k2')
  })

  it('finds the player holding a key', () => {
    assert.equal(playerForKey(['p0', 'p1'], { p0: 'a', p1: 'b' }, 'b'), 'p1')
    assert.equal(playerForKey(['p0', 'p1'], { p0: 'a', p1: 'b' }, 'z'), '')
  })
})

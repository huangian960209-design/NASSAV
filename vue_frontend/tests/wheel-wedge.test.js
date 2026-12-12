import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import {
  FAN_GAP,
  FAN_SPREAD,
  PETAL_GAP,
  PETAL_INNER,
  PETAL_OUTER,
  WHEEL_CENTER,
  ACTOR_WHEEL_SLOTS,
  WHEEL_SLOTS,
  WHEEL_VIEW,
  petalAnchor,
  petalSpan,
  fanPetals,
  fanReachPath,
  petalLift,
  petalPath,
  polarPoint,
} from '../src/lib/wheel-wedge.js'

describe('filter wheel wedges', () => {
  it('draws three wider petals on the actor wheel', () => {
    assert.deepEqual(
      ACTOR_WHEEL_SLOTS.map((slot) => slot.kind),
      ['download', 'genre', 'cast']
    )
    assert.equal(petalSpan(3), 117)
    assert.ok(petalSpan(3) > petalSpan(6))
    const centers = ACTOR_WHEEL_SLOTS.map((slot) => slot.center)
    assert.equal((centers[1] - centers[0] + 360) % 360, 120)
    assert.equal((centers[2] - centers[1] + 360) % 360, 120)
    const path = petalPath(330, 3)
    assert.match(path, /^M /)
    assert.match(path, /Z$/)
    assert.equal(path.match(/A /g).length, 6)
  })

  it('keeps six library slots', () => {
    assert.equal(WHEEL_SLOTS.length, 6)
    assert.deepEqual(
      WHEEL_SLOTS.map((slot) => slot.kind),
      ['download', 'region', 'actor', 'genre', 'publisher', 'series']
    )
  })

  it('draws a closed annular sector around the right-hand slot', () => {
    const path = petalPath(90)
    assert.match(path, /^M /)
    assert.match(path, /Z$/)
    assert.equal(path.match(/A /g).length, 6)
    const top = polarPoint(WHEEL_CENTER, WHEEL_CENTER, PETAL_OUTER, 0)
    assert.ok(Math.abs(top.x - WHEEL_CENTER) < 0.01)
    assert.ok(top.y < WHEEL_CENTER)
    const right = petalAnchor(90)
    const left = Number.parseFloat(right.left)
    const y = Number.parseFloat(right.top)
    assert.ok(left > 50)
    assert.ok(Math.abs(y - 50) < 1)
    assert.ok(left < 100)
    assert.ok(PETAL_INNER < PETAL_OUTER)
    assert.ok(PETAL_OUTER < WHEEL_VIEW / 2)
  })

  it('places the download slot in the upper left', () => {
    const anchor = petalAnchor(330)
    assert.ok(Number.parseFloat(anchor.left) < 50)
    assert.ok(Number.parseFloat(anchor.top) < 50)
  })

  it('places the region slot beside download', () => {
    const download = WHEEL_SLOTS.find((slot) => slot.kind === 'download')
    const region = WHEEL_SLOTS.find((slot) => slot.kind === 'region')
    const gap = Math.min(
      Math.abs(region.center - download.center),
      360 - Math.abs(region.center - download.center)
    )
    assert.equal(gap, 60)
  })

  it('keeps a hit bridge from the petal out to the fan', () => {
    const path = fanReachPath(90, 4)
    const inner = polarPoint(WHEEL_CENTER, WHEEL_CENTER, PETAL_OUTER - 8, 90 - FAN_SPREAD / 2 - 10)
    assert.match(path, /^M /)
    assert.match(path, /Z$/)
    assert.match(path, new RegExp(inner.x.toFixed(2)))
    assert.match(path, new RegExp(inner.y.toFixed(2)))
  })

  it('spreads four cells across a semicircle centered on the parent slot', () => {
    const parent = 90
    const fans = fanPetals(parent, 4)
    const step = fans[1].center - fans[0].center
    const cell = step - FAN_GAP
    const mid = (fans[1].center + fans[2].center) / 2
    assert.equal(fans.length, 4)
    assert.ok(Math.abs(mid - parent) < 0.01)
    assert.ok(Math.abs(4 * cell + 3 * FAN_GAP - FAN_SPREAD) < 0.01)
    assert.match(fans[0].d, /Z$/)
  })

  it('keeps a narrow gap and lifts the upper-left slot outward', () => {
    assert.ok(PETAL_GAP < 6)
    const lift = petalLift(330)
    assert.ok(lift.x < 0)
    assert.ok(lift.y < 0)
  })
})

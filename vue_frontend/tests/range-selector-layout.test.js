import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import {
  CALLOUT_PAIR_SPREAD,
  RANGE_HIT_PX,
  assignCalloutRows,
  layoutRangeHandles,
  layoutRangeHitTargets,
  snapToFrame,
  timeAtClientX,
  zoomWindowForRange,
} from '../src/lib/range-selector-layout.js'

describe('range selector layout', () => {
  it('spreads a short range into separate callout chips', () => {
    const layout = layoutRangeHandles({
      startSeconds: 3600,
      endSeconds: 3600.1,
      duration: 7200,
      trackWidthPx: 1000,
    })
    assert.equal(layout.callout, true)
    assert.equal(layout.crowded, true)
    assert.equal(layout.ultraShort, true)
    assert.ok(layout.start.shiftPx < 0)
    assert.ok(Math.abs(layout.end.shiftPx + layout.start.shiftPx) < 0.001)
    assert.ok(layout.gapPx + layout.end.shiftPx * 2 >= CALLOUT_PAIR_SPREAD - 0.01)
  })

  it('stacks overlapping callout pairs onto extra rows', () => {
    const rows = assignCalloutRows([
      { key: 'a', left: 0, right: 180 },
      { key: 'b', left: 20, right: 200 },
      { key: 'c', left: 400, right: 560 },
    ])
    assert.equal(rows.get('a'), 0)
    assert.equal(rows.get('b'), 1)
    assert.equal(rows.get('c'), 0)
  })

  it('leaves a wide range on one column without a loupe', () => {
    const layout = layoutRangeHandles({
      startSeconds: 60,
      endSeconds: 600,
      duration: 1200,
      trackWidthPx: 1000,
    })
    assert.equal(layout.crowded, false)
    assert.equal(layout.ultraShort, false)
    assert.equal(layout.start.shiftPx, 0)
    assert.equal(layout.end.shiftPx, 0)
  })

  it('gives a tiny range a full-size hit and separates a cluster', () => {
    const lone = layoutRangeHitTargets(
      [{ key: 'lone', startSeconds: 100, endSeconds: 100.2 }],
      7200,
      1000
    )
    assert.equal(lone[0].width, RANGE_HIT_PX)
    assert.equal(lone[0].row, 0)
    assert.equal(lone[0].lifted, false)
    assert.equal(lone[0].expandable, true)
    assert.ok(lone[0].clusterId)

    const cluster = layoutRangeHitTargets(
      [
        { key: 'a', startSeconds: 100, endSeconds: 100.2 },
        { key: 'b', startSeconds: 100.3, endSeconds: 100.5 },
        { key: 'c', startSeconds: 1000, endSeconds: 2500 },
      ],
      7200,
      1000
    )
    const a = cluster.find((item) => item.key === 'a')
    const b = cluster.find((item) => item.key === 'b')
    const c = cluster.find((item) => item.key === 'c')
    assert.equal(a.lifted, true)
    assert.equal(b.lifted, true)
    assert.equal(a.expandable, true)
    assert.equal(a.clusterId, b.clusterId)
    assert.equal(a.row, 0)
    assert.ok(Math.abs(a.left - b.left) >= RANGE_HIT_PX)
    assert.equal(c.lifted, false)
    assert.equal(c.expandable, false)
    assert.ok(c.width > RANGE_HIT_PX)
  })

  it('snaps to frames and maps a pointer into the zoom window', () => {
    assert.equal(snapToFrame(1.02), 1.033)
    assert.equal(snapToFrame(1.04, 0.1), 1)
    const zoom = zoomWindowForRange(100, 100.1, 7200, 280)
    assert.ok(zoom.windowStart <= 100)
    assert.ok(zoom.windowEnd >= 100.1)
    assert.ok(zoom.windowEnd - zoom.windowStart > 0.1)
    const mid = timeAtClientX(150, { left: 50, width: 200 }, zoom.windowStart, zoom.windowEnd)
    const span = zoom.windowEnd - zoom.windowStart
    assert.ok(Math.abs(mid - (zoom.windowStart + span * 0.5)) < 0.001)
  })
})

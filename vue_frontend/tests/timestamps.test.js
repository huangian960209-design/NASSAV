import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import {
  extractNoteTimestamps,
  extractNoteTimelineMarkers,
  formatRangeClock,
  formatSecondsToBracketRangeTimestamp,
  formatSecondsToBracketTimestamp,
  parseTimestampToSeconds,
  splitNoteByTimestamps,
  removeNoteTimestampByRaw,
  replaceNoteRangeByRaw,
  resolvePendingRangeDraft,
  timestampPercent,
} from '../src/lib/timestamps.js'

describe('timestamps', () => {
  it('parses mm:ss and hh:mm:ss', () => {
    assert.equal(parseTimestampToSeconds('12:34'), 754)
    assert.equal(parseTimestampToSeconds('1:05:10'), 3910)
  })

  it('splits bracketed and plain timestamps', () => {
    const segments = splitNoteByTimestamps('開頭 [12:34] 結尾 0:45')
    assert.equal(segments.filter((s) => s.type === 'timestamp').length, 2)
    assert.equal(segments[1].seconds, 754)
  })

  it('formats seconds to bracket timestamps', () => {
    assert.equal(formatSecondsToBracketTimestamp(2857), '[47:37]')
    assert.equal(formatSecondsToBracketTimestamp(3910), '[1:05:10]')
  })

  it('extracts unique sorted note timestamps', () => {
    const markers = extractNoteTimestamps('片段 [12:34] 重複 [12:34] 結尾 0:45')
    assert.equal(markers.length, 2)
    assert.equal(markers[0].display, '0:45')
    assert.equal(markers[1].seconds, 754)
  })

  it('maps timestamp to track percent', () => {
    assert.equal(timestampPercent(90, 180), 50)
  })

  it('parses range timestamps without splitting inner points', () => {
    const segments = splitNoteByTimestamps('精華 [12:34~15:00] 結尾 [0:45]')
    assert.equal(segments.filter((s) => s.type === 'range').length, 1)
    assert.equal(segments.filter((s) => s.type === 'timestamp').length, 1)
    const range = segments.find((s) => s.type === 'range')
    assert.equal(range.startSeconds, 754)
    assert.equal(range.endSeconds, 900)
  })

  it('extracts point and range timeline markers', () => {
    const markers = extractNoteTimelineMarkers('A [1:00~2:30] B [3:00]')
    assert.equal(markers.length, 2)
    assert.equal(markers[0].kind, 'range')
    assert.equal(markers[0].startSeconds, 60)
    assert.equal(markers[0].endSeconds, 150)
    assert.equal(markers[0].colorIndex, 0)
    assert.equal(markers[1].kind, 'point')
    assert.equal(markers[1].seconds, 180)
    assert.deepEqual(extractNoteTimestamps('A [1:00~2:30] B [3:00]').length, 1)
  })

  it('formats bracket range timestamps', () => {
    assert.equal(formatSecondsToBracketRangeTimestamp(754, 900), '[12:34~15:00]')
  })

  it('assigns distinct colorIndex per range marker', () => {
    const markers = extractNoteTimelineMarkers('[1:00~2:00] x [10:00~12:00] y [20:00~21:00]')
    const ranges = markers.filter((item) => item.kind === 'range')
    assert.equal(ranges.length, 3)
    assert.deepEqual(
      ranges.map((item) => item.colorIndex),
      [0, 1, 2]
    )
  })

  it('removes first matching timestamp or range from note text', () => {
    assert.equal(removeNoteTimestampByRaw('a [12:34] b', '[12:34]'), 'a  b')
    assert.equal(
      removeNoteTimestampByRaw('x [1:00~2:00] y [10:00~12:00]', '[1:00~2:00]'),
      'x  y [10:00~12:00]'
    )
    assert.equal(removeNoteTimestampByRaw('no ts', '[12:34]'), 'no ts')
  })

  it('resolves pending range draft end at playback position', () => {
    assert.equal(resolvePendingRangeDraft(null, 50, 100), null)
    assert.deepEqual(resolvePendingRangeDraft(60, 60, 100, 1), {
      kind: 'range',
      startSeconds: 60,
      endSeconds: 60,
      colorIndex: 1,
      draft: true,
    })
    assert.deepEqual(resolvePendingRangeDraft(60, 90, 100, 2), {
      kind: 'range',
      startSeconds: 60,
      endSeconds: 90,
      colorIndex: 2,
      draft: true,
    })
    assert.deepEqual(resolvePendingRangeDraft(60, 120, 100, 0), {
      kind: 'range',
      startSeconds: 60,
      endSeconds: 100,
      colorIndex: 0,
      draft: true,
    })
  })

  it('keeps whole-second range text and preserves frame fractions', () => {
    assert.equal(formatRangeClock(754), '12:34')
    assert.equal(formatRangeClock(754.5), '12:34.5')
    assert.equal(formatRangeClock(1.033), '0:01.033')
    assert.equal(formatSecondsToBracketRangeTimestamp(754, 900), '[12:34~15:00]')
    assert.equal(formatSecondsToBracketRangeTimestamp(754.5, 755.033), '[12:34.5~12:35.033]')
    const segments = splitNoteByTimestamps('精華 [12:34.5~12:35.033] 後')
    const range = segments.find((item) => item.type === 'range')
    assert.equal(range.startSeconds, 754.5)
    assert.equal(range.endSeconds, 755.033)
    assert.equal(
      replaceNoteRangeByRaw('前 [12:34~15:00] 後', '[12:34~15:00]', 754.5, 900),
      '前 [12:34.5~15:00] 後'
    )
    assert.equal(
      replaceNoteRangeByRaw('前 [12:34~15:00] 後', '[12:34~15:00]', 754, 900),
      '前 [12:34~15:00] 後'
    )
  })
})

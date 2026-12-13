import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import {
  fanFilterValue,
  fanWindow,
  orderWheelOptions,
  resetFanCells,
  stepFanCell,
} from '../src/lib/wheel-options.js'

describe('wheel option order', () => {
  const groups = [
    { id: 1, name: '少量', resource_count: 2 },
    { id: 2, name: '置頂少', resource_count: 1 },
    { id: 3, name: '很多', resource_count: 40 },
    { id: 4, name: '置頂多', resource_count: 9 },
  ]

  it('puts 全部 first, then pins, then the rest by count', () => {
    const ordered = orderWheelOptions(groups, [4, 2])
    assert.deepEqual(
      ordered.map((item) => item.label),
      ['全部', '置頂多', '置頂少', '很多', '少量']
    )
  })

  it('opens the fan at the current choice', () => {
    const ordered = orderWheelOptions(groups, [4])
    const visible = fanWindow(ordered, '3', 4)
    assert.deepEqual(
      visible.map((item) => item.label),
      ['很多', '少量', '置頂少', '全部']
    )
  })

  it('leaves the other three cells blank when the choice is 全部', () => {
    const ordered = orderWheelOptions(groups, [4, 2])
    const visible = fanWindow(ordered, '', 4)
    assert.deepEqual(
      visible.map((item) => item?.label || ''),
      ['全部', '', '', '']
    )
  })

  it('drops a repeated library id before laying out the fan', () => {
    const ordered = orderWheelOptions(
      [
        { id: 1, name: '彩月七緒', resource_count: 8 },
        { id: 1, name: '彩月七緒', resource_count: 8 },
        { id: 2, name: '佐山愛', resource_count: 3 },
      ],
      []
    )
    assert.deepEqual(
      ordered.map((item) => item.label),
      ['全部', '彩月七緒', '佐山愛']
    )
    const visible = fanWindow(ordered, '1', 4)
    const labels = visible.map((item) => item?.label || '')
    assert.deepEqual(labels, ['彩月七緒', '佐山愛', '全部', ''])
    assert.equal(new Set(labels.filter(Boolean)).size, labels.filter(Boolean).length)
  })

  it('scrolls one fan cell without moving the other three', () => {
    const ordered = orderWheelOptions(groups, [4, 2])
    const start = ['', null, null, null]
    const first = stepFanCell(ordered, start, 0, 1)
    assert.deepEqual(
      first.map((value) => value || ''),
      ['4', '', '', '']
    )
    const second = stepFanCell(ordered, first, 1, 1)
    assert.deepEqual(second, ['4', '2', null, null])
    const blocked = stepFanCell(ordered, second, 2, 1)
    assert.equal(blocked[0], '4')
    assert.equal(blocked[1], '2')
    assert.equal(blocked[2], '3')
    assert.equal(blocked[3], null)
    assert.equal(fanFilterValue(blocked), '4,2,3')
  })

  it('blanks the other cells when one cell is 全部', () => {
    const ordered = orderWheelOptions(groups, [])
    const filled = ['3', '1', '2', '4']
    const moved = stepFanCell(ordered, filled, 1, -1)
    assert.deepEqual(moved, [null, '', null, null])
    assert.equal(fanFilterValue(moved), '')
  })

  it('keeps a locked cell when another cell becomes 全部', () => {
    const ordered = orderWheelOptions(groups, [])
    const filled = ['3', '1', '2', '4']
    const moved = stepFanCell(ordered, filled, 1, -1, [true, false, false, false])
    assert.deepEqual(moved, ['3', '', null, null])
    assert.equal(fanFilterValue(moved), '3')
  })

  it('does not scroll a locked cell', () => {
    const ordered = orderWheelOptions(groups, [4])
    const cells = ['4', '1', null, null]
    const moved = stepFanCell(ordered, cells, 0, 1, [true, false, false, false])
    assert.deepEqual(moved, cells)
  })

  it('right-click reset returns unlocked cells to 全部 and blanks', () => {
    const filled = ['3', '1', '2', '4']
    assert.deepEqual(resetFanCells(filled, []), ['', null, null, null])
    assert.equal(fanFilterValue(resetFanCells(filled, [])), '')
  })

  it('right-click reset keeps locked cells', () => {
    const filled = ['3', '1', '2', '4']
    const kept = resetFanCells(filled, [true, false, false, true])
    assert.deepEqual(kept, ['3', null, null, '4'])
    assert.equal(fanFilterValue(kept), '3,4')
    assert.deepEqual(resetFanCells(filled, [false, true, false, false]), [null, '1', null, null])
    assert.deepEqual(resetFanCells(['3', '', '2', '4'], [false, true, false, false]), [
      null,
      '',
      null,
      null,
    ])
  })

  it('does not repeat a choice across the four cells', () => {
    const ordered = orderWheelOptions(groups.slice(0, 2), [])
    const visible = fanWindow(ordered, '1', 4)
    const labels = visible.map((item) => item?.label || '')
    assert.deepEqual(labels, ['少量', '置頂少', '全部', ''])
    assert.equal(new Set(labels.filter(Boolean)).size, labels.filter(Boolean).length)
  })
})

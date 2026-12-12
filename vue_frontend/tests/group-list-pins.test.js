import assert from 'node:assert/strict'
import { test } from 'node:test'

import {
  loadGroupListPins,
  saveGroupListPins,
  sortGroupsByPins,
  toggleGroupListPin,
} from '../src/lib/group-list-pins.js'

test('toggleGroupListPin prepends new pin and removes existing', () => {
  assert.deepEqual(toggleGroupListPin(3, []), [3])
  assert.deepEqual(toggleGroupListPin(1, [3]), [1, 3])
  assert.deepEqual(toggleGroupListPin(3, [1, 3, 2]), [1, 2])
})

test('sortGroupsByPins keeps pinned order then remaining items', () => {
  const groups = [
    { id: 1, name: 'a' },
    { id: 2, name: 'b' },
    { id: 3, name: 'c' },
  ]
  const sorted = sortGroupsByPins(groups, [3, 1])
  assert.deepEqual(
    sorted.map((g) => g.id),
    [3, 1, 2]
  )
})

test('group list pins persist per scope in storage', () => {
  const storage = {
    data: {},
    getItem(key) {
      return this.data[key] ?? null
    },
    setItem(key, value) {
      this.data[key] = value
    },
  }

  saveGroupListPins('genres', [5, 2], storage)
  saveGroupListPins('actors', [9], storage)
  assert.deepEqual(loadGroupListPins('genres', storage), [5, 2])
  assert.deepEqual(loadGroupListPins('actors', storage), [9])
  assert.deepEqual(loadGroupListPins('publishers', storage), [])
})

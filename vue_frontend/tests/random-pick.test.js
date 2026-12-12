import assert from 'node:assert/strict'
import { test } from 'node:test'

import {
  computeResourcePickWeight,
  pickWeightedRandom,
} from '../src/lib/random-pick.js'
import { buildResourceListParams } from '../src/lib/resource-list-params.js'

test('computeResourcePickWeight favors unwatched over watched', () => {
  const unwatched = computeResourcePickWeight({ watched: false, rating: 0 })
  const watched = computeResourcePickWeight({ watched: true, rating: 0 })
  assert.ok(unwatched > watched)
})

test('pickWeightedRandom returns null for empty input', () => {
  assert.equal(pickWeightedRandom([]), null)
})

test('pickWeightedRandom respects weights with deterministic rng', () => {
  const candidates = [
    { avid: 'LOW', watched: true, rating: 0 },
    { avid: 'HIGH', watched: false, rating: 4, is_favorite: true, has_video: true },
  ]
  const picked = pickWeightedRandom(candidates, () => 0.99)
  assert.equal(picked.avid, 'HIGH')
})

test('buildResourceListParams maps rated filters', () => {
  assert.deepEqual(buildResourceListParams({ filterStatus: 'rated' }), { has_rating: true })
  assert.deepEqual(buildResourceListParams({ filterStatus: 'unrated' }), { has_rating: false })
})

test('buildResourceListParams maps a specific region and ignores all regions', () => {
  assert.deepEqual(buildResourceListParams({ region: '日本' }), { region: '日本' })
  assert.deepEqual(buildResourceListParams({ region: 'all' }), {})
  assert.deepEqual(buildResourceListParams({ region: '' }), {})
})

test('buildResourceListParams maps wheel filters', () => {
  assert.deepEqual(
    buildResourceListParams({
      genre: '2,9',
      genreMatch: 'all',
      series: '15',
      fileExists: 'true',
    }),
    { genre: '2,9', genre_match: 'all', series: '15', file_exists: 'true' }
  )
  assert.deepEqual(buildResourceListParams({ genreMatch: 'all', fileExists: '' }), {})
  assert.deepEqual(buildResourceListParams({ fileExists: 'false' }), { file_exists: 'false' })
  assert.deepEqual(buildResourceListParams({ castSize: 'solo' }), { cast_size: 'solo' })
  assert.deepEqual(buildResourceListParams({ castSize: 'multi' }), { cast_size: 'multi' })
  assert.deepEqual(buildResourceListParams({ castSize: '' }), {})
  assert.deepEqual(buildResourceListParams({ castSize: 'all' }), {})
})

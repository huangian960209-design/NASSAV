import assert from 'node:assert/strict'
import { test } from 'node:test'

import { hasAdvancedSearchSyntax, parseAdvancedSearch } from '../src/lib/filter.js'
import {
  buildResourcesRouteQuery,
  parseResourcesRouteQuery,
  resourcesRouteQueryMatchesState,
} from '../src/lib/resources-url-filters.js'

test('parseAdvancedSearch matches backend token rules', () => {
  const parsed = parseAdvancedSearch('foo bar -spam #tag actor:甲 publisher:乙')
  assert.deepEqual(parsed.includeTerms, ['foo', 'bar'])
  assert.deepEqual(parsed.excludeTerms, ['spam'])
  assert.deepEqual(parsed.genres, ['tag'])
  assert.deepEqual(parsed.actors, ['甲'])
  assert.deepEqual(parsed.publishers, ['乙'])
})

test('hasAdvancedSearchSyntax detects field and exclude markers', () => {
  assert.equal(hasAdvancedSearchSyntax('simple'), false)
  assert.equal(hasAdvancedSearchSyntax('a b'), true)
  assert.equal(hasAdvancedSearchSyntax('actor:foo'), true)
})

test('resources URL filters round-trip', () => {
  const state = {
    page: 2,
    pageSize: 24,
    searchQuery: 'alpha -beta #類 actor:演',
    filterStatus: 'rated',
    sortBy: 'rating',
    sortOrder: 'asc',
    actor: '12',
    genre: '',
    publisher: '3',
    minRating: '3',
    region: '日本',
  }
  const query = buildResourcesRouteQuery(state)
  const parsed = parseResourcesRouteQuery(query)
  assert.equal(parsed.page, 2)
  assert.equal(parsed.pageSize, 24)
  assert.equal(parsed.searchQuery, state.searchQuery)
  assert.equal(parsed.filterStatus, 'rated')
  assert.equal(parsed.sortBy, 'rating')
  assert.equal(parsed.sortOrder, 'asc')
  assert.equal(parsed.actor, '12')
  assert.equal(parsed.publisher, '3')
  assert.equal(parsed.minRating, '3')
  assert.equal(parsed.region, '日本')
  assert.equal(parsed.series, '')
  assert.equal(parsed.genreMatch, 'any')
  assert.equal(parsed.fileExists, '')
  assert.ok(resourcesRouteQueryMatchesState(parsed, query))
})

test('resources URL keeps wheel filters', () => {
  const state = {
    page: 1,
    pageSize: 18,
    searchQuery: '',
    filterStatus: 'all',
    sortBy: 'metadata_create_time',
    sortOrder: 'desc',
    actor: '4,8',
    genre: '2,9',
    publisher: '',
    series: '15',
    minRating: '',
    region: '日本,歐美',
    genreMatch: 'all',
    fileExists: 'false',
  }
  const query = buildResourcesRouteQuery(state)
  const parsed = parseResourcesRouteQuery(query)
  assert.equal(parsed.actor, '4,8')
  assert.equal(parsed.genre, '2,9')
  assert.equal(parsed.series, '15')
  assert.equal(parsed.region, '日本,歐美')
  assert.equal(parsed.genreMatch, 'all')
  assert.equal(parsed.fileExists, 'false')
  assert.ok(resourcesRouteQueryMatchesState(parsed, query))
})

import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  filterPeople,
  mergePeople,
  personOccurrences,
  subtitleOperationLabel,
  removeDictionaryPerson,
  restoreExcludedPerson,
} from '../src/lib/subtitle-dictionary.js'
const people = [
  {
    id: 'a',
    name_ja: 'たくみ',
    name_zh: '巧',
    name_en: 'Takumi',
    aliases: ['ＴＡＫＵ'],
    confirmed: false,
    color: 1,
  },
  {
    id: 'b',
    name_ja: 'ゆかり',
    name_zh: '由香里',
    name_en: 'Yukari',
    aliases: [],
    confirmed: true,
    color: 3,
  },
]
test('dictionary searches normalized names and aliases and separates confirmation states', () => {
  for (const query of ['たくみ', '巧', 'takumi', 'taku'])
    assert.equal(filterPeople(people, query)[0].id, 'a')
  assert.deepEqual(
    filterPeople(people, '', 'pending').map((person) => person.id),
    ['a']
  )
  assert.deepEqual(
    filterPeople(people, '', 'confirmed').map((person) => person.id),
    ['b']
  )
  assert.deepEqual(filterPeople(people, 'missing'), [])
})
test('merging preserves target identity and adds source multilingual names without mutating input', () => {
  const merged = mergePeople(people, 'a', 'b')
  assert.equal(merged.length, 1)
  assert.equal(people.length, 2)
  assert.equal(merged[0].id, 'b')
  assert.equal(merged[0].color, 3)
  assert.equal(merged[0].confirmed, true)
  assert.ok(merged[0].aliases.includes('Takumi'))
  assert.equal(mergePeople(people, 'a', 'a'), people)
})
test('occurrence evidence uses loaded cues only, deduplicates and avoids embedded Latin matches', () => {
  const cues = [
    { startTime: 15, endTime: 17, text: 'Takumi, hello' },
    { startTime: 2, endTime: 4, text: 'たくみさん' },
    { startTime: 9, endTime: 10, text: 'NotTakumi' },
    { startTime: NaN, endTime: 2, text: '巧' },
  ]
  const video = { querySelectorAll: () => [{ track: { cues } }, { track: { cues } }] }
  assert.deepEqual(
    personOccurrences(video, people[0]).map((record) => record.start),
    [2, 15]
  )
  assert.deepEqual(personOccurrences({ querySelectorAll: () => [] }, people[0]), [])
})
test('task labels never expose internal operation identifiers', () => {
  assert.equal(subtitleOperationLabel('entities'), '人名辨識')
  assert.equal(subtitleOperationLabel('unknown'), '字幕處理')
})

test('delete and exclude are separate drafts, preserve other identities, and can be discarded or unblocked', () => {
  const book = { revision: 4, characters: people, excluded: [] }
  const removed = removeDictionaryPerson(book, 'a')
  assert.equal(book.characters.length, 2)
  assert.deepEqual(removed.characters, [people[1]])
  assert.deepEqual(removed.excluded, [])
  const excluded = removeDictionaryPerson(book, 'a', true)
  assert.equal(excluded.excluded[0].id, 'a')
  assert.deepEqual(excluded.excluded[0].aliases, people[0].aliases)
  assert.equal(excluded.characters[0].color, 3)
  assert.deepEqual(restoreExcludedPerson(excluded, 'a').excluded, [])
  assert.equal(removeDictionaryPerson(book, 'missing', true), book)
  assert.equal(
    removeDictionaryPerson({ revision: 0, characters: [people[0]] }, 'a').characters.length,
    0
  )
})

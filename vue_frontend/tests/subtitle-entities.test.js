import assert from 'node:assert/strict'
import { test } from 'node:test'
import { entityParts } from '../src/lib/subtitle-entities.js'
const characters = [
  {
    id: 'one',
    name_ja: '田中',
    name_en: 'Tanaka',
    aliases: ['田中先生'],
    color: 1,
    confirmed: true,
  },
  { id: 'two', name_ja: '美咲', color: 3, confirmed: false },
]
test('only confirmed names colored, titles and remaining text preserved', () => {
  const parts = entityParts('田中先生と美咲', characters)
  assert.equal(parts.map((p) => p.text).join(''), ' 田中 先生と美咲')
  assert.deepEqual(
    parts.filter((p) => p.id),
    [{ text: '田中', id: 'one', color: 1 }]
  )
  assert.equal(entityParts('Tanaka', characters).find((p) => p.id).id, 'one')
})
test('ambiguous aliases never merged or highlighted; off and uniform modes', () => {
  assert.ok(
    !entityParts('田中', [
      ...characters,
      { id: 'other', name_ja: '田中', confirmed: true, color: 2 },
    ]).some((p) => p.id)
  )
  assert.equal(entityParts('田中', characters, 'uniform').find((p) => p.id).color, 0)
  assert.deepEqual(entityParts('田中', characters, 'off'), [{ text: '田中' }])
})
test('English names do not match inside another word', () =>
  assert.ok(!entityParts('Tanakas', characters).some((p) => p.id)))

test('Chinese subtitle spellings use the confirmed lexicon name without changing Japanese', () => {
  const people = [
    {
      id: 'asagi',
      name_ja: 'アサギ',
      name_zh: '淺木',
      zh_aliases: ['阿薩吉'],
      confirmed: true,
      color: 3,
    },
  ]
  const display = (text, language, chars = people) =>
    entityParts(text, chars, 'individual', language)
      .map((p) => p.text)
      .join('')
  assert.equal(display('阿薩吉和由香里', 'zh'), ' 淺木 和由香里')
  assert.equal(display('阿薩吉和由香里', 'zh-TW'), ' 淺木 和由香里')
  assert.equal(display('アサギ', 'ja'), ' アサギ ')
  assert.equal(display('阿薩吉', 'zh', [{ ...people[0], confirmed: false }]), '阿薩吉')
  assert.equal(display('阿薩吉', 'zh', [...people, { ...people[0], id: 'other' }]), '阿薩吉')
})

test('name spacing preserves existing spaces, line breaks and shares adjacent separators', () => {
  const display = (text) =>
    entityParts(text, characters)
      .map((p) => p.text)
      .join('')
  assert.equal(display('田中'), ' 田中 ')
  assert.equal(display('Hi Tanaka !'), 'Hi Tanaka !')
  assert.equal(display('田中田中'), ' 田中 田中 ')
  assert.equal(display('田中\n田中'), ' 田中\n田中 ')
})

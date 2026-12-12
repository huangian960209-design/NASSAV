import assert from 'node:assert/strict'
import test from 'node:test'

import { parseActorProfilePaste } from '../src/lib/actor-profile-paste.js'

test('貼上分段個人資料時填入對應欄位', () => {
  const parsed = parseActorProfilePaste(`生日:
2000年9月18日
26嵗
星座:
處女座
身長:
161cm
三圍:
胸 88 腰 58 臀 87
罩杯:
D`)

  assert.deepEqual(parsed, {
    birthday: '2000-09-18',
    height_cm: 161,
    bust_cm: 88,
    waist_cm: 58,
    hip_cm: 87,
    cup_size: 'D',
  })
})

test('同一行的標籤與收錄數量也能辨識', () => {
  const parsed = parseActorProfilePaste(`生日：1988年5月24日
身長: 163 cm
罩杯: e
收錄: 262部A片 570張寫真`)

  assert.equal(parsed.birthday, '1988-05-24')
  assert.equal(parsed.height_cm, 163)
  assert.equal(parsed.cup_size, 'E')
  assert.equal(parsed.catalog_work_count, 262)
  assert.equal(parsed.catalog_photo_count, 570)
})

test('英吋三圍與帶年齡的日期也能對應', () => {
  const parsed = parseActorProfilePaste(`158cm / 35D - 22 - 33
1988-02-21 (38歲)`)

  assert.deepEqual(parsed, {
    birthday: '1988-02-21',
    height_cm: 158,
    bust_cm: 89,
    waist_cm: 56,
    hip_cm: 84,
    cup_size: 'D',
  })
})

test('胸圍字母就是罩杯', () => {
  const parsed = parseActorProfilePaste('胸 88D 腰 58 臀 87')
  assert.equal(parsed.bust_cm, 88)
  assert.equal(parsed.waist_cm, 58)
  assert.equal(parsed.hip_cm, 87)
  assert.equal(parsed.cup_size, 'D')

  const wrapped = parseActorProfilePaste('胸 89（G） 腰 60 臀 94')
  assert.equal(wrapped.bust_cm, 89)
  assert.equal(wrapped.cup_size, 'G')
})

test('已是公分的罩杯三圍不再換算', () => {
  const parsed = parseActorProfilePaste('88D-58-87')
  assert.equal(parsed.bust_cm, 88)
  assert.equal(parsed.waist_cm, 58)
  assert.equal(parsed.hip_cm, 87)
  assert.equal(parsed.cup_size, 'D')
})

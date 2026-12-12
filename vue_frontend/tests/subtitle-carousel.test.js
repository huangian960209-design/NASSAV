import assert from 'node:assert/strict'
import { test } from 'node:test'
import { subtitleCarouselOptions, subtitleCarouselRelease } from '../src/lib/subtitle-carousel.js'

test('empty or duplicated subtitle choices always start with a single disabled-subtitles choice', () => {
  assert.deepEqual(subtitleCarouselOptions([]), [{ value: '', label: '關閉字幕' }])
  assert.deepEqual(
    subtitleCarouselOptions([
      { value: 'ja', label: '日本語' },
      { value: '', label: 'Off' },
      { value: 'ja', label: 'duplicate' },
      { value: 'en', label: 'English' },
    ]).map((item) => item.value),
    ['', 'ja', 'en']
  )
})

test('drag snaps to the nearest choice in both directions and stays within available subtitles', () => {
  assert.equal(subtitleCarouselRelease(1, 3, -99, 200), 1)
  assert.equal(subtitleCarouselRelease(1, 3, -101, 200), 2)
  assert.equal(subtitleCarouselRelease(1, 3, 101, 200), 0)
  assert.equal(subtitleCarouselRelease(0, 3, 300, 200), 0)
  assert.equal(subtitleCarouselRelease(2, 3, -300, 200), 2)
  assert.equal(subtitleCarouselRelease(0, 1, -300, 200), 0)
})

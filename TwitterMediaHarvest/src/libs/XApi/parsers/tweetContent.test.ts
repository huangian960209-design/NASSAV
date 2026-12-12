import { tweetContent } from './tweetContent'

it.each([
  {
    name: 'long post',
    source: {
      note_tweet: { note_tweet_results: { result: { text: '完整長文' } } },
    },
    expected: '完整長文',
  },
  { name: 'ordinary post', source: {}, expected: '原文' },
  {
    name: 'invalid note',
    source: { note_tweet: { note_tweet_results: { result: { text: null } } } },
    expected: '原文',
  },
])('reads content for $name', ({ source, expected }) => {
  expect(tweetContent(source, '原文')).toBe(expected)
})

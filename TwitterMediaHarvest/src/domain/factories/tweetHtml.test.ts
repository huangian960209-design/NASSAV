import { Tweet } from '../valueObjects/tweet'
import { TweetUser } from '../valueObjects/tweetUser'
import { tweetHtml } from './tweetHtml'

const tweet = new Tweet({
  id: '123',
  createdAt: new Date('2026-11-26T00:00:00Z'),
  hashtags: [],
  content: '第一行\n<script>alert("x")</script> & 第二行',
  images: [],
  videos: [],
  user: new TweetUser({
    userId: '456',
    displayName: '<作者>',
    screenName: 'author',
    isProtected: false,
  }),
})
describe('offline tweet HTML', () => {
  it.each([
    ['short link', '【超かわいい】 https://t.co/AZ3MKjTBuq', '【超かわいい】'],
    ['post link', '文字 https://x.com/author/status/123?s=20', '文字'],
    ['external URL', '官網 https://example.com', '官網 https://example.com'],
    ['only link', 'https://t.co/AZ3MKjTBuq', '（此推文沒有文字內容）'],
  ])('separates %s from the article', (_name, content, expected) => {
    const html = tweetHtml(new Tweet({ ...tweet.mapBy(value => value), content }), 'video.mp4')
    expect(html).toContain(`<article>${expected}</article>`)
    expect(html).toContain('href="https://x.com/author/status/123"')
  })
  it('includes author, full content, time and original URL while escaping markup', () => {
    const html = tweetHtml(tweet, 'video.mp4')
    expect(html).toContain('&lt;作者&gt;')
    expect(html).toContain('@author')
    expect(html).toContain('2026-11-26T00:00:00.000Z')
    expect(html).toContain('https://x.com/author/status/123')
    expect(html).toContain(
      '第一行\n&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt; &amp; 第二行'
    )
    expect(html).not.toContain('<script>')
    expect(html).toContain('charset="utf-8"')
    expect(html).not.toContain('<img')
  })
  it('references the corresponding thumbnail using an escaped relative filename', () => {
    const html = tweetHtml(tweet, 'user/video.mp4', 'user/封面 #1.jpg')
    expect(html).toContain('src="%E5%B0%81%E9%9D%A2%20%231.jpg"')
    expect(html).not.toContain('src="user/')
  })
})

import type { Tweet } from '../valueObjects/tweet'

export function escapeHtml(value: string): string {
  return value.replace(
    /[&<>"']/g,
    char =>
      ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[
        char
      ]!
  )
}

export function tweetHtml(
  tweet: Tweet,
  videoFilename: string,
  thumbnailFilename?: string
): string {
  const author = tweet.user.mapBy(value => value)
  const url = `https://x.com/${encodeURIComponent(author.screenName)}/status/${encodeURIComponent(tweet.id)}`
  const date = tweet.mapBy(value => value.createdAt)
  const published = Number.isNaN(date.getTime()) ? '未知' : date.toISOString()
  const content = tweet.content
    .replace(/https?:\/\/(?:t\.co\/[A-Za-z0-9]+|(?:www\.)?(?:x|twitter)\.com\/(?:[A-Za-z0-9_]+\/status|i\/web\/status)\/\d+)(?:\?[^\s<>]*)?/gi, '')
    .split('\n')
    .map(line => line.trimEnd())
    .join('\n')
    .trim()
  const image = thumbnailFilename
    ? `<figure><img src="${escapeHtml(encodeURIComponent(thumbnailFilename.replace(/\\/g, '/').split('/').pop()!))}" alt="影片縮圖"><figcaption>本機影片縮圖</figcaption></figure>`
    : ''
  return `<!doctype html>
<html lang="zh-TW"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src 'self' file: data:; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'"><title>${escapeHtml(author.displayName)} — ${escapeHtml(tweet.id)}</title>
<style>body{font-family:system-ui,sans-serif;max-width:56rem;margin:3rem auto;padding:0 1.5rem;line-height:1.7;color-scheme:light dark}article{white-space:pre-wrap;overflow-wrap:anywhere}img{max-width:100%;height:auto}figure{margin:2rem 0}dl{overflow-wrap:anywhere}dt{font-weight:bold}dd{margin:0 0 1rem}</style></head>
<body><h1>${escapeHtml(author.displayName)}</h1><p>發文者：@${escapeHtml(author.screenName)}</p><dl><dt>使用者 ID</dt><dd>${escapeHtml(author.userId)}</dd><dt>發布時間（UTC）</dt><dd>${escapeHtml(published)}</dd><dt>推文 ID</dt><dd>${escapeHtml(tweet.id)}</dd><dt>對應影片</dt><dd>${escapeHtml(videoFilename)}</dd></dl><article>${escapeHtml(content || '（此推文沒有文字內容）')}</article>${image}<p><a href="${escapeHtml(url)}" rel="noopener noreferrer">查看 X 原始推文</a></p><footer>由 NASSAV : X 下載器儲存。發文者不一定是影片原創作者。</footer></body></html>`
}

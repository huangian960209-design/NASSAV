import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import test from 'node:test'
import postcss from 'postcss'
import tabletLayoutMedia, {
  classifyWidthQuery,
  prefixDesktopSelector,
  prefixMobileSelector,
} from '../postcss/tablet-layout-media.js'
import { isTabletUserAgent } from '../src/lib/tablet-layout.js'

const root = dirname(fileURLToPath(import.meta.url))

test('iPad 與 Android 平板算平板，手機與電腦不算', () => {
  assert.equal(isTabletUserAgent({ userAgent: 'Mozilla/5.0 (iPad; CPU OS 17_0 like Mac OS X)' }), true)
  assert.equal(
    isTabletUserAgent({
      userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)',
      platform: 'MacIntel',
      maxTouchPoints: 5,
    }),
    true
  )
  assert.equal(
    isTabletUserAgent({
      userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)',
      platform: 'MacIntel',
      maxTouchPoints: 0,
    }),
    false
  )
  assert.equal(
    isTabletUserAgent({ userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) Mobile' }),
    false
  )
  assert.equal(isTabletUserAgent({ userAgent: 'Mozilla/5.0 (Linux; Android 14; Pixel Tablet)' }), true)
  assert.equal(
    isTabletUserAgent({ userAgent: 'Mozilla/5.0 (Linux; Android 14; Pixel 8) Mobile' }),
    false
  )
  assert.equal(isTabletUserAgent({ userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' }), false)
})

test('寬度查詢分成手機版、電腦版與不處理', () => {
  assert.equal(classifyWidthQuery('(max-width: 767px)'), 'mobile')
  assert.equal(classifyWidthQuery('(max-width: 520px)'), 'mobile')
  assert.equal(classifyWidthQuery('(max-width: 200px)'), 'ignore')
  assert.equal(classifyWidthQuery('(width < 48rem)'), 'mobile')
  assert.equal(classifyWidthQuery('(width < 40rem)'), 'mobile')
  assert.equal(classifyWidthQuery('(min-width: 1024px)'), 'desktop')
  assert.equal(classifyWidthQuery('(min-width: 640px)'), 'desktop')
  assert.equal(classifyWidthQuery('(width >= 40rem)'), 'desktop')
  assert.equal(classifyWidthQuery('(prefers-reduced-motion: reduce)'), 'ignore')
  assert.equal(classifyWidthQuery('((hover: none) and (pointer: coarse))'), 'ignore')
})

test('選擇器掛上平板手機版與電腦版條件', () => {
  assert.equal(prefixMobileSelector('.sidebar'), 'html[data-layout="mobile"] .sidebar')
  assert.equal(prefixMobileSelector('html'), 'html[data-layout="mobile"]')
  assert.equal(prefixMobileSelector(':root'), 'html[data-layout="mobile"]')
  assert.equal(
    prefixDesktopSelector('.wide'),
    'html:not([data-layout="mobile"]) .wide'
  )
})

test('PostCSS 讓手機版規則在平板屬性下生效，並擋住較寬斷點', async () => {
  const input = `
    @media (max-width: 767px) {
      .sidebar { display: none; }
      html { font-size: 14px; }
    }
    @media (min-width: 1024px) {
      .wide { display: flex; }
    }
    @media (width >= 40rem) {
      .sm\\:flex { display: flex; }
    }
    @media (width < 48rem) {
      .max-md\\:block { display: block; }
    }
    @media (max-width: 200px) {
      .tiny { display: none; }
    }
    @media (prefers-reduced-motion: reduce) {
      .still { animation: none; }
    }
    @media (max-width: 767px), ((hover: none) and (pointer: coarse)) {
      .touch { display: none; }
    }
    @container actor-hero (max-width: 48rem) {
      .hero { display: block; }
    }
  `
  const result = await postcss([tabletLayoutMedia()]).process(input, { from: undefined })
  const css = result.css

  assert.match(css, /html\[data-layout="mobile"\] \.sidebar/)
  assert.match(css, /html\[data-layout="mobile"\] \{\s*font-size: 14px;/)
  assert.match(css, /html:not\(\[data-layout="mobile"\]\) \.wide/)
  assert.match(css, /html:not\(\[data-layout="mobile"\]\) \.sm\\:flex/)
  assert.match(css, /html\[data-layout="mobile"\] \.max-md\\:block/)
  assert.match(css, /html\[data-layout="mobile"\] \.hero/)
  assert.match(css, /@media \(max-width: 767px\), \(\(hover: none\) and \(pointer: coarse\)\)/)
  assert.doesNotMatch(css, /html\[data-layout="mobile"\] \.tiny/)
  assert.doesNotMatch(css, /html:not\(\[data-layout="mobile"\]\) \.still/)
  assert.equal(css.match(/\.wide/g).length, 1)
})

test('首頁在繪製前就會為平板寫入手機版標記', () => {
  const html = readFileSync(join(root, '../index.html'), 'utf8')
  assert.match(html, /nassav-tablet-layout/)
  assert.match(html, /data-layout/)
  assert.match(html, /iPad/)
  assert.match(html, /MacIntel/)
})

import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

const cssPath = join(dirname(fileURLToPath(import.meta.url)), '../src/styles/main.css')
const css = readFileSync(cssPath, 'utf8')

test('liquid glass tokens exist for both themes and have a non-blur fallback', () => {
  const required = [
    '--glass-bg:',
    '--glass-bg-strong:',
    '--glass-border:',
    '--glass-blur:',
    '--glass-saturate:',
    '--glass-shadow:',
    '--radius-sm:',
    '--radius-md:',
    '--radius-lg:',
    '--radius-xl:',
    '--duration-fast:',
    '--duration-normal:',
    '--ease-standard:',
    '--ambient-1:',
    '--ambient-2:',
    '--ambient-3:',
    '--scrollbar-thumb:',
    '.glass-surface',
    '.glass-surface-strong',
    'prefers-reduced-transparency',
    '@supports ((backdrop-filter: blur(1px)) or (-webkit-backdrop-filter: blur(1px)))',
  ]

  for (const token of required) {
    assert.ok(css.includes(token), `missing ${token}`)
  }

  const lightMode = css.split('body.light-mode')[1] || ''
  assert.match(lightMode, /--glass-bg:\s*rgba\(252,\s*253,\s*255/)
  assert.match(lightMode, /--glass-shadow:/)
  assert.match(lightMode, /--ambient-1:/)
  assert.match(lightMode, /background:\s*var\(--glass-solid\)/)
  assert.match(css, /--accent-primary:\s*#f08a74/)
  assert.match(css, /input:not\(\[type='checkbox'\]\)/)
  assert.match(css, /\.tw-btn-primary:focus-visible/)
  assert.match(css, /\.tw-btn-primary:disabled/)
})

test('board button gradients and spring curves exist', () => {
  for (const token of [
    '--btn-primary:',
    '--btn-primary-hover:',
    '--btn-primary-active:',
    '--spring-pane:',
    '--spring-pane-ms:',
    '--spring-press:',
    '.glass-pick',
  ]) {
    assert.ok(css.includes(token), `missing ${token}`)
  }
  assert.match(css, /--spring-pane-ms:\s*0ms/)
})

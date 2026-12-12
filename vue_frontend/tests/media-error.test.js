import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createRequire } from 'node:module'
import { readdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import path from 'node:path'
import { shouldReportMediaError } from '../src/lib/media-error.js'
import { patchPlayerError } from '../../desktop/scripts/player-error-adapter.mjs'
import { cancelTheaterVideoLoad } from '../src/lib/theater-stream-prepare.js'

const require = createRequire(import.meta.url)
const packages = fileURLToPath(new URL('../node_modules/.pnpm/', import.meta.url))
const parser = readdirSync(packages).find((name) => name.startsWith('@babel+parser@'))
const { parse } = require(path.join(packages, parser, 'node_modules/@babel/parser'))
const media = (overrides) => ({
  isConnected: true,
  error: { code: 4 },
  getAttribute: () => '/video.mp4',
  ...overrides,
})

test('navigation and cleanup do not report failures, genuine playback errors still do', () => {
  assert.equal(shouldReportMediaError(media({ isConnected: false })), false)
  assert.equal(shouldReportMediaError(media({ error: { code: 1 } })), false)
  assert.equal(shouldReportMediaError(media({ error: null })), false)
  assert.equal(shouldReportMediaError(media({ getAttribute: () => '' })), false)
  for (const code of [2, 3, 4])
    assert.equal(shouldReportMediaError(media({ error: { code } })), true)
})

test('packaged resource handler skips navigation errors while retaining the real toast', () => {
  const original = 'function fail(){toast.error("影片無法播放，請確認檔案格式或重新下載")}'
  const patched = patchPlayerError(original, { parse })
  parse(patched, { sourceType: 'module' })
  assert.equal(patchPlayerError(patched, { parse }), patched)
  const messages = []
  const fail = new Function('toast', `${patched}; return fail`)({
    error: (message) => messages.push(message),
  })
  fail({ target: media({ isConnected: false }) })
  fail({ target: media({ getAttribute: () => '' }) })
  fail({ target: media({ error: { code: 1 } }) })
  assert.equal(messages.length, 0)
  fail({ target: media() })
  assert.equal(messages.length, 1)
  assert.throws(() => patchPlayerError('function unrelated(){}', { parse }), /uniquely identify/)
})

test('media cleanup removes the source without setting an empty URL', () => {
  let source = '/video.mp4'
  let emptyAssignments = 0
  const video = {
    get src() {
      return source
    },
    set src(value) {
      if (!value) emptyAssignments++
      source = value
    },
    pause() {},
    removeAttribute() {
      source = undefined
    },
    load() {
      assert.equal(source, undefined)
    },
  }
  cancelTheaterVideoLoad(video)
  assert.equal(emptyAssignments, 0)
})

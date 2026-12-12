import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import {
  isPointerInScrubBand,
  resolveScrubDuration,
  scrubPreviewLeftPx,
  scrubRatioFromClientX,
  scrubTimeFromRatio,
  scrubTrackInsetsForWidth,
  shouldAttemptPreviewSeek,
} from '../src/lib/progress-scrub-preview.js'

describe('progress scrub preview', () => {
  const hostRect = { top: 100, left: 50, width: 400, height: 300 }

  it('detects pointer inside bottom scrub band', () => {
    assert.equal(isPointerInScrubBand(200, 370, hostRect), true)
    assert.equal(isPointerInScrubBand(200, 200, hostRect), false)
    assert.equal(isPointerInScrubBand(55, 370, hostRect), false)
    assert.equal(isPointerInScrubBand(200, 410, hostRect), false)
  })

  it('maps clientX to scrub ratio across inset track', () => {
    assert.equal(scrubRatioFromClientX(71.85, hostRect), 0)
    assert.equal(scrubRatioFromClientX(428.6, hostRect), 1)
    assert.equal(scrubRatioFromClientX(250.225, hostRect), 0.5)
  })

  it('maps ratio to time within duration', () => {
    assert.equal(scrubTimeFromRatio(0.5, 3600), 1800)
    assert.equal(scrubTimeFromRatio(1.2, 100), 100)
  })

  it('prefers the main video live duration over stale state', () => {
    assert.equal(resolveScrubDuration(1580, 1600), 1580)
    assert.equal(resolveScrubDuration(Number.NaN, 1600), 1600)
  })

  it('skips seek when delta is small', () => {
    assert.equal(shouldAttemptPreviewSeek(120, 121, 1.25), false)
    assert.equal(shouldAttemptPreviewSeek(120, 122, 1.25), true)
  })

  it('clamps preview box within track', () => {
    assert.equal(scrubPreviewLeftPx(0, 400), 21.85)
    const mid = scrubPreviewLeftPx(0.5, 400)
    assert.ok(mid > 21.85 && mid < 400 - 168)
    assert.equal(scrubPreviewLeftPx(1, 400), 400 - 21.4 - 168)
  })

  it('uses wider insets when Chromium switches to large controls', () => {
    const narrow = scrubTrackInsetsForWidth(1440)
    const wide = scrubTrackInsetsForWidth(1441)
    assert.deepEqual(narrow, { left: 21.85, right: 21.4 })
    assert.equal(wide.left - narrow.left, 16)
    assert.equal(wide.right - narrow.right, 16)
    const wideHost = { top: 0, left: 0, width: 1600, height: 900 }
    assert.equal(scrubRatioFromClientX(wide.left, wideHost, wide.left, wide.right), 0)
    assert.equal(
      scrubRatioFromClientX(1600 - wide.right, wideHost, wide.left, wide.right),
      1
    )
  })
})

import assert from 'node:assert/strict'
import { test } from 'node:test'
import { subtitleProgress, subtitleTimingEvidence } from '../src/lib/subtitle-progress.js'

test('ASR preparation, VAD, loading and validation are factual separate stages', () => {
  const labels = {
    asr_assets: '驗證語音模型資產',
    asr_vad: '偵測語音區段',
    asr_loading: '載入語音辨識模型',
    asr_validation: '驗證辨識結果與快取',
  }
  for (const [stage, label] of Object.entries(labels)) {
    const view = subtitleProgress({ state: 'running', stage, progress: null })
    assert.equal(view.label, label)
    assert.equal(view.percent, null)
    assert.equal(view.steps.find((step) => step.current).key, 'recognition')
  }
})

test('timing evidence distinguishes usable tokens, local text updates and legacy statistics', () => {
  const lines = subtitleTimingEvidence({
    alignment_summary: {
      source_segments: 537,
      token_segments: 534,
      segment_only_segments: 3,
      fallback_reasons: { text_changed: 3 },
    },
  })
  assert.match(lines[0], /534/)
  assert.match(lines[1], /3 個區間因文字更新/)
  assert.match(subtitleTimingEvidence({ unaligned_segments: 537 })[0], /尚未區分原因/)
  assert.deepEqual(subtitleTimingEvidence(null), [])
})

test('GPU resource waiting is indeterminate within recognition', () => {
  const view = subtitleProgress({ state: 'running', stage: 'waiting_gpu', progress: null })
  assert.equal(view.label, '等待可用 GPU 記憶體')
  assert.ok(view.indeterminate)
  assert.equal(view.steps.find((step) => step.current).key, 'recognition')
})

test('displays callback stage percent without manufacturing overall progress', () => {
  const view = subtitleProgress({
    state: 'running',
    stage: 'transcribe_ja',
    progress: 30,
    mode: 'all',
  })
  assert.equal(view.percent, 30)
  assert.equal(view.label, '辨識日語')
  assert.ok(view.steps.find((step) => step.key === 'recognition').current)
  assert.ok(!view.steps.find((step) => step.key === 'done').complete)
})
test('unknown or initial zero progress is indeterminate, with no invented timer', () => {
  for (const progress of [null, undefined, 0]) {
    assert.ok(subtitleProgress({ state: 'running', stage: 'audio', progress }).indeterminate)
  }
  assert.equal(
    subtitleProgress({ state: 'queued', stage: 'queued', progress: null }).indeterminate,
    false
  )
})
test('Japanese jobs omit translation and downloads appear at their actual position', () => {
  assert.ok(
    !subtitleProgress({ state: 'running', mode: 'ja', stage: 'transcribe_ja' }).steps.some(
      (step) => step.key === 'translation'
    )
  )
  const view = subtitleProgress({
    state: 'running',
    mode: 'all',
    stage: 'translation_model',
    progress: 40,
  })
  assert.ok(view.steps.find((step) => step.key === 'recognition').complete)
  assert.ok(view.steps.find((step) => step.key === 'download').current)
  assert.ok(!view.steps.find((step) => step.key === 'translation').complete)
})
test('completion, failure and cancellation preserve true job state', () => {
  const done = subtitleProgress({ state: 'done', progress: 3, mode: 'all' })
  assert.equal(done.percent, 100)
  assert.ok(done.steps.every((step) => step.complete))
  for (const state of ['failed', 'cancelled', 'cancelling']) {
    const view = subtitleProgress({ state, progress: null })
    assert.ok(!view.done && !view.running && !view.indeterminate)
    assert.notEqual(view.percent, 100)
  }
  assert.equal(subtitleProgress(null), null)
  assert.equal(subtitleProgress({ state: 'idle' }), null)
})

test('alignment, segmentation and timing validation expose their real callback stages', () => {
  for (const stage of ['alignment', 'segmentation', 'timing_validation']) {
    const view = subtitleProgress({ state: 'running', stage, progress: 50, mode: 'all' })
    assert.equal(view.percent, 50)
    assert.ok(view.steps.find((step) => step.key === stage).current)
    assert.ok(!view.steps.find((step) => step.key === 'done').complete)
  }
})

test('postproduction only shows the stages needed by the task', () => {
  const edit = subtitleProgress({
    state: 'running',
    operation: 'resegment',
    stage: 'segmentation',
    mode: 'all',
  })
  assert.deepEqual(
    edit.steps.map((s) => s.key),
    ['timing_cache', 'segmentation', 'timing_validation', 'saving', 'done']
  )
  const translated = subtitleProgress({
    state: 'running',
    operation: 'retranslate',
    stage: 'translate_zh',
    mode: 'zh',
  })
  assert.ok(!translated.steps.some((s) => ['audio', 'recognition', 'segmentation'].includes(s.key)))
  const restored = subtitleProgress({ state: 'running', operation: 'restore', stage: 'saving' })
  assert.deepEqual(
    restored.steps.map((s) => s.key),
    ['timing_cache', 'saving', 'done']
  )
})

test('bounded timestamp retries remain in recognition with indeterminate progress', () => {
  const view = subtitleProgress({
    state: 'running',
    stage: 'retry_timing',
    progress: null,
    operation: 'generate',
  })
  assert.equal(view.label, '局部重試異常時間戳')
  assert.ok(view.indeterminate)
  assert.ok(view.steps.find((s) => s.key === 'recognition').current)
})

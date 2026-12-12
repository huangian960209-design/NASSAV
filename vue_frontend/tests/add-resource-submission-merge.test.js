import assert from 'node:assert/strict'
import test from 'node:test'

const {
  mergeAddResourceSubmissionResults,
  carryOverSubmissionJobs,
  lookupSubmissionScrapeJob,
  partitionSubmissionJobs,
} = await import('../src/lib/add-resource-submission-merge.js')

const visibleJobs = [
  { task_id: 'a', avid: 'A', action: 'add', state: 'queued' },
  { task_id: 'b', avid: 'B', action: 'add', state: 'running' },
  { task_id: 'c', avid: 'C', action: 'add', state: 'succeeded' },
  { task_id: 'd', avid: 'D', action: 'add', state: 'failed', error_code: 500, message: 'x' },
]

test('carryOverSubmissionJobs drops succeeded jobs only', () => {
  const previous = [
    { avid: 'A', task_id: 'a' },
    { avid: 'B', task_id: 'b' },
    { avid: 'C', task_id: 'c' },
    { avid: 'D', task_id: 'd' },
  ]
  assert.deepEqual(carryOverSubmissionJobs(previous, visibleJobs), [
    { avid: 'A', task_id: 'a' },
    { avid: 'B', task_id: 'b' },
    { avid: 'D', task_id: 'd' },
  ])
})

test('lookupSubmissionScrapeJob falls back to avid when task_id is stale', () => {
  const accepted = { avid: 'C', task_id: 'stale-id' }
  assert.equal(lookupSubmissionScrapeJob(accepted, visibleJobs)?.task_id, 'c')
})

test('partitionSubmissionJobs keeps in-flight and completed jobs in the list', () => {
  const partitioned = partitionSubmissionJobs(
    [
      { avid: 'A', task_id: 'a' },
      { avid: 'B', task_id: 'b' },
      { avid: 'C', task_id: 'stale-id' },
    ],
    visibleJobs
  )
  assert.deepEqual(partitioned.success, ['C'])
  assert.deepEqual(partitioned.running, ['B'])
  assert.equal(partitioned.jobs.length, 3)
})

test('merge keeps incomplete jobs when submitting another batch', () => {
  const previous = {
    total: 1,
    jobs: [{ avid: 'OLD-001', task_id: 'old' }],
    queued: ['OLD-001'],
    running: [],
    success: [],
    exists: [],
    failed: [],
    submissionFailed: [],
  }
  const incoming = {
    total: 1,
    jobs: [{ avid: 'NEW-002', task_id: 'new' }],
    queued: ['NEW-002'],
    running: [],
    success: [],
    exists: [],
    failed: [],
    submissionFailed: [],
  }
  const merged = mergeAddResourceSubmissionResults(previous, incoming, [
    { task_id: 'old', avid: 'OLD-001', action: 'add', state: 'queued' },
  ])
  assert.equal(merged.jobs.length, 2)
  assert.deepEqual(
    merged.jobs.map((job) => job.task_id).sort(),
    ['new', 'old']
  )
})

test('merge drops succeeded jobs from previous.success even without live scrape state', () => {
  const previous = {
    total: 2,
    jobs: [
      { avid: 'DONE-001', task_id: 'done' },
      { avid: 'OLD-001', task_id: 'old' },
    ],
    success: ['DONE-001'],
    queued: ['OLD-001'],
    running: [],
    exists: [],
    failed: [],
    submissionFailed: [],
  }
  const incoming = {
    total: 1,
    jobs: [{ avid: 'NEW-002', task_id: 'new' }],
    queued: ['NEW-002'],
    running: [],
    success: [],
    exists: [],
    failed: [],
    submissionFailed: [],
  }
  const merged = mergeAddResourceSubmissionResults(previous, incoming, [
    { task_id: 'old', avid: 'OLD-001', action: 'add', state: 'queued' },
  ])
  assert.deepEqual(
    merged.jobs.map((job) => job.avid),
    ['OLD-001', 'NEW-002']
  )
  assert.deepEqual(merged.success, [])
})

test('carryOverSubmissionJobs respects previous.success when scrape snapshot is gone', () => {
  const kept = carryOverSubmissionJobs(
    [
      { avid: 'DONE-001', task_id: 'done' },
      { avid: 'OLD-001', task_id: 'old' },
    ],
    [],
    ['DONE-001']
  )
  assert.deepEqual(kept, [{ avid: 'OLD-001', task_id: 'old' }])
})

test('resubmitting same avid replaces previous failed entry', () => {
  const previous = {
    total: 1,
    jobs: [{ avid: 'SSIS-001', task_id: 'old-fail' }],
    queued: [],
    running: [],
    success: [],
    exists: [],
    failed: [{ avid: 'SSIS-001', code: 500, message: 'x' }],
    submissionFailed: [],
  }
  const incoming = {
    total: 1,
    jobs: [{ avid: 'SSIS-001', task_id: 'new-queued' }],
    queued: ['SSIS-001'],
    running: [],
    success: [],
    exists: [],
    failed: [],
    submissionFailed: [],
  }
  const merged = mergeAddResourceSubmissionResults(previous, incoming, [
    { task_id: 'old-fail', avid: 'SSIS-001', action: 'add', state: 'failed' },
  ])
  assert.deepEqual(merged.jobs, [{ avid: 'SSIS-001', task_id: 'new-queued' }])
})

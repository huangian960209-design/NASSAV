/**
 * When submitting another batch on the add-resource page, keep in-flight scrape jobs
 * and drop only jobs that already succeeded.
 */

/** @typedef {{ avid?: string, task_id?: string }} SubmissionJobRef */

/**
 * Match a batch submission entry to the live scrape job (task_id first, then avid).
 * @param {SubmissionJobRef | null | undefined} accepted
 * @param {Array<{ task_id?: string, avid?: string, action?: string, state?: string }>} visibleJobs
 */
export function lookupSubmissionScrapeJob(accepted, visibleJobs) {
  if (!accepted || !Array.isArray(visibleJobs)) return null
  const byTaskId = new Map()
  for (const job of visibleJobs) {
    if (job?.task_id) byTaskId.set(job.task_id, job)
  }
  if (accepted.task_id && byTaskId.has(accepted.task_id)) {
    return byTaskId.get(accepted.task_id)
  }
  const avid = String(accepted.avid || '').toUpperCase()
  if (!avid) return null
  return visibleJobs.find((job) => job.avid === avid && job.action === 'add') || null
}

/**
 * @param {SubmissionJobRef} accepted
 * @param {Array<object>} visibleJobs
 * @param {Set<string> | null | undefined} librarySucceededAvids
 */
export function submissionJobState(accepted, visibleJobs, librarySucceededAvids = null) {
  const scrapeJob = lookupSubmissionScrapeJob(accepted, visibleJobs)
  if (scrapeJob?.state === 'queued' || scrapeJob?.state === 'running') {
    return scrapeJob.state
  }
  if (scrapeJob?.state) return scrapeJob.state
  const avid = String(accepted?.avid || '').toUpperCase()
  if (avid && librarySucceededAvids?.has(avid)) return 'succeeded'
  return 'queued'
}

/**
 * Split persisted job refs into status buckets while keeping every ref in `jobs` for display.
 * @param {SubmissionJobRef[]} acceptedJobs
 * @param {Array<object>} visibleJobs
 * @param {Set<string> | null | undefined} librarySucceededAvids
 */
export function partitionSubmissionJobs(acceptedJobs, visibleJobs, librarySucceededAvids = null) {
  const jobs = []
  const queued = []
  const running = []
  const success = []
  const failed = []
  for (const accepted of acceptedJobs || []) {
    if (!accepted?.avid) continue
    const scrapeJob = lookupSubmissionScrapeJob(accepted, visibleJobs)
    const state = submissionJobState(accepted, visibleJobs, librarySucceededAvids)
    const normalized =
      scrapeJob?.task_id && scrapeJob.task_id !== accepted.task_id
        ? { avid: accepted.avid, task_id: scrapeJob.task_id }
        : { avid: accepted.avid, task_id: scrapeJob?.task_id || accepted.task_id }

    jobs.push(normalized)
    if (state === 'succeeded') {
      success.push(normalized.avid)
    } else if (state === 'failed') {
      failed.push({
        avid: normalized.avid,
        code: scrapeJob?.error_code || 500,
        message: scrapeJob?.message,
      })
    } else if (state === 'running') {
      running.push(normalized.avid)
    } else {
      queued.push(normalized.avid)
    }
  }
  return { jobs, queued, running, success, failed }
}

/**
 * @param {SubmissionJobRef[]} previousJobs
 * @param {Array<object>} visibleJobs
 * @param {string[] | null | undefined} previousSucceededAvids - last rendered 已完成 list
 */
export function carryOverSubmissionJobs(previousJobs, visibleJobs, previousSucceededAvids = null) {
  if (!Array.isArray(previousJobs) || previousJobs.length === 0) return []
  const succeededAvids = new Set(
    (previousSucceededAvids || []).map((avid) => String(avid || '').toUpperCase()).filter(Boolean)
  )
  const kept = []
  for (const entry of previousJobs) {
    if (!entry?.task_id && !entry?.avid) continue
    const avid = String(entry.avid || '').toUpperCase()
    if (avid && succeededAvids.has(avid)) continue
    if (submissionJobState(entry, visibleJobs) === 'succeeded') continue
    kept.push(entry)
  }
  return kept
}

function uniqueAvids(items) {
  return [...new Set(items.filter(Boolean))]
}

function mergeFailedEntries(carried, incoming, resubmitAvids) {
  const byAvid = new Map()
  for (const item of carried) {
    if (!item?.avid || resubmitAvids.has(item.avid)) continue
    byAvid.set(item.avid, item)
  }
  for (const item of incoming) {
    if (!item?.avid) continue
    byAvid.set(item.avid, item)
  }
  return [...byAvid.values()]
}

/**
 * @param {object|null} previous - persisted batch result on the page
 * @param {object} incoming - result payload from the latest submit
 * @param {Array<object>} visibleJobs - live scrape jobs from the resource store
 */
export function mergeAddResourceSubmissionResults(previous, incoming, visibleJobs) {
  if (!previous?.jobs?.length) return incoming

  const resubmitAvids = new Set(
    uniqueAvids([
      ...(incoming.jobs || []).map((job) => job.avid),
      ...(incoming.queued || []),
      ...(incoming.exists || []),
      ...(incoming.failed || []).map((item) => item.avid),
      ...(incoming.submissionFailed || []).map((item) => item.avid),
    ])
  )

  const carriedJobs = carryOverSubmissionJobs(
    previous.jobs,
    visibleJobs,
    previous.success
  ).filter((job) => !resubmitAvids.has(job.avid))

  const seenTaskIds = new Set(carriedJobs.map((job) => job.task_id))
  const jobs = [...carriedJobs]
  for (const job of incoming.jobs || []) {
    if (!job?.task_id || seenTaskIds.has(job.task_id)) continue
    jobs.push(job)
    seenTaskIds.add(job.task_id)
  }

  const exists = uniqueAvids([...(previous.exists || []), ...(incoming.exists || [])])
  const submissionFailed = mergeFailedEntries(
    previous.submissionFailed || [],
    incoming.submissionFailed || incoming.failed || [],
    resubmitAvids
  )

  const total = Math.max(jobs.length, incoming.total || 0, exists.length)

  return {
    ...incoming,
    data: incoming.data ?? previous.data,
    queued: [...(incoming.queued || [])],
    running: [],
    exists,
    failed: [],
    success: [],
    total,
    jobs,
    submissionFailed,
  }
}

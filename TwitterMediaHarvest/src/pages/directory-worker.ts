import {
  getDirectory,
  getJob,
  writeDocument,
  writeMedia,
} from '#infra/localDirectory'

self.onmessage = async event => {
  const id = Number(event.data)
  const report = (action: string, values = {}) =>
    self.postMessage({ action: `nassav:directory:${action}`, id, ...values })
  try {
    const job = await getJob(id)
    if (!job || job.state === 'complete') return
    const directory = await getDirectory(job.destination)
    if (
      !directory ||
      (await directory.queryPermission({ mode: 'readwrite' })) !== 'granted'
    ) {
      report('permission')
      return
    }
    await navigator.locks.request(`nassav-file-${job.filename}`, async () => {
      const fileSize =
        typeof job.document === 'string'
          ? await writeDocument(directory, job.filename, job.document)
          : await writeMedia(
              directory,
              job,
              new AbortController().signal,
              () => undefined
            )
      report('complete', { fileSize })
    })
  } catch (error) {
    report('failed', { error: String(error) })
  }
}

import { getJob, saveJob } from '#infra/localDirectory'
import Browser from 'webextension-polyfill'

type OffscreenApi = {
  hasDocument(): Promise<boolean>
  createDocument(options: {
    url: string
    reasons: string[]
    justification: string
  }): Promise<void>
}
let creating: Promise<void> | undefined

export async function enqueueBackgroundDirectory(id: number): Promise<void> {
  const offscreen = (
    globalThis as unknown as { chrome: { offscreen: OffscreenApi } }
  ).chrome.offscreen
  if (!offscreen) throw new Error('請更新 Chrome / Edge 以支援背景下載。')
  if (!creating) {
    creating = (async () => {
      if (!(await offscreen.hasDocument()))
        await offscreen.createDocument({
          url: 'directory-offscreen.html',
          reasons: ['WORKERS'],
          justification:
            'Run a dedicated worker to stream X media into the user-authorized local directory without opening tabs.',
        })
    })().finally(() => {
      creating = undefined
    })
  }
  await creating
  const job = await getJob(id)
  if (!job || job.state === 'complete') return
  await saveJob({ ...job, state: 'running' })
  const response = (await Browser.runtime.sendMessage({
    target: 'nassav-directory-offscreen',
    id,
  })) as { ok?: boolean }
  if (!response?.ok) throw new Error('背景下載未能啟動。')
}

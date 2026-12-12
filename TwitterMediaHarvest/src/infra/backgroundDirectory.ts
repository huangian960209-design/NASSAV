import { enqueueBackgroundDirectory } from '../serviceWorker/backgroundDirectory'
import { getJob } from './localDirectory'
import Browser from 'webextension-polyfill'

export async function dispatchDirectoryJob(id: number): Promise<void> {
  if (typeof window === 'undefined') {
    await enqueueBackgroundDirectory(id)
    await waitForDirectoryJob(id)
    return
  }
  const response = (await Browser.runtime.sendMessage({
    action: 'nassav:directory:enqueue',
    id,
  })) as { ok?: boolean; error?: string }
  if (!response?.ok) throw new Error(response?.error || '無法啟動背景下載。')
  await waitForDirectoryJob(id)
}

// An accepted worker message is not a completed download. Only report success
// after the writable stream is closed and the service worker records completion.
export async function waitForDirectoryJob(id: number): Promise<void> {
  const deadline = Date.now() + 30 * 60 * 1000
  while (Date.now() < deadline) {
    const job = await getJob(id)
    if (!job) throw new Error('下載工作不存在。')
    if (job.state === 'complete') return
    if (job.state === 'failed' || job.state === 'queued')
      throw new Error(job.error || '請到擴充功能設定重新選擇並授權下載資料夾。')
    await new Promise(resolve => setTimeout(resolve, 1000))
  }
  throw new Error('下載等待逾時，請檢查網路與下載資料夾。')
}

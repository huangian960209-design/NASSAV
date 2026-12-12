import type { DomainEventPublisher } from '#domain/eventPublisher'
import DownloadCompleted from '#domain/events/DownloadCompleted'
import DownloadInterrupted from '#domain/events/DownloadInterrupted'
import { getJob, saveJob } from '#infra/localDirectory'
import { enqueueBackgroundDirectory } from './backgroundDirectory'
import Browser, { type Runtime } from 'webextension-polyfill'

export function isDirectoryMessage(message: unknown): message is {
  action: string
  id: number
  fileSize?: number
  error?: string
} {
  return (
    typeof message === 'object' &&
    message !== null &&
    'action' in message &&
    typeof message.action === 'string' &&
    message.action.startsWith('nassav:directory:')
  )
}

export async function handleDirectoryMessage(
  message: { action: string; id: number; fileSize?: number; error?: string },
  sender: Runtime.MessageSender,
  publisher: DomainEventPublisher
) {
  // Only our own transfer page may update jobs, never X content scripts.
  const page = Browser.runtime.getURL('directory-download.html')
  const offscreen = Browser.runtime.getURL('directory-offscreen.html')
  const ownPage =
    sender.id === Browser.runtime.id &&
    sender.url?.startsWith(Browser.runtime.getURL(''))
  if (message.action === 'nassav:directory:enqueue' && ownPage) {
    try {
      await enqueueBackgroundDirectory(message.id)
      return { ok: true }
    } catch (error) {
      return { ok: false, error: String(error) }
    }
  }
  if (
    sender.id !== Browser.runtime.id ||
    ![page, offscreen].includes(sender.url?.split('#')[0] ?? '')
  )
    return Promise.resolve({ ok: false })
  return (async () => {
    try {
      const job = await getJob(message.id)
      if (!job) throw new Error('下載工作不存在。')
      if (message.action === 'nassav:directory:start') {
        if (job.state === 'complete') throw new Error('工作已完成。')
        await saveJob({ ...job, state: 'running' })
      } else if (message.action === 'nassav:directory:permission') {
        await saveJob({
          ...job,
          state: 'queued',
          error: '請到擴充功能設定重新選擇並授權下載資料夾，再重試下載。',
        })
        await Browser.action.setBadgeText({ text: '!' })
        await Browser.notifications.create('nassav-directory-permission', {
          type: 'basic',
          iconUrl: Browser.runtime.getURL('assets/icons/icon@128.png'),
          title: 'NASSAV : X 下載器',
          message: '請到擴充功能設定重新選擇並授權下載資料夾，再重試下載。',
        })
      } else if (message.action === 'nassav:directory:complete') {
        if (
          job.state !== 'running' ||
          typeof message.fileSize !== 'number' ||
          !Number.isSafeInteger(message.fileSize) ||
          message.fileSize < 0
        )
          throw new Error('無效的完成訊息。')
        await saveJob({ ...job, state: 'complete', fileSize: message.fileSize })
        if (job.tracked) await publisher.publish(new DownloadCompleted(job.id))
      } else if (message.action === 'nassav:directory:failed') {
        if (job.state !== 'complete') {
          await saveJob({
            ...job,
            state: 'failed',
            error: String(message.error),
          })
          if (job.tracked)
            await publisher.publish(
              new DownloadInterrupted(job.id, String(message.error))
            )
          else
            await Browser.notifications.create({
              type: 'basic',
              iconUrl: Browser.runtime.getURL('assets/icons/icon@128.png'),
              title: 'NASSAV 儲存失敗',
              message: `${job.filename}：${String(message.error)}`,
            })
        }
      } else throw new Error('未知的下載訊息。')
      return { ok: true }
    } catch (error) {
      return { ok: false, error: String(error) }
    }
  })()
}

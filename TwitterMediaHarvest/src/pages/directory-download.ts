import {
  chooseDirectory,
  getDirectory,
  getJob,
  writeMedia,
} from '#infra/localDirectory'
import Browser from 'webextension-polyfill'

const status = document.getElementById('status')!
const folder = document.getElementById('folder')!
const choose = document.getElementById('choose') as HTMLButtonElement
const start = document.getElementById('start') as HTMLButtonElement
const cancel = document.getElementById('cancel') as HTMLButtonElement
const id = Number(location.hash.slice(1))
let directory: Awaited<ReturnType<typeof getDirectory>>
let busy = false
let controller: AbortController | undefined

async function run(prompt: boolean) {
  await navigator.locks.request(
    `nassav-directory-job-${id}`,
    { ifAvailable: true },
    async lock => {
      if (!lock) {
        status.textContent = '此工作正在另一個分頁下載。'
        return
      }
      await performDownload(prompt)
    }
  )
}

async function performDownload(prompt: boolean) {
  if (busy) return
  try {
    if (!directory) {
      status.textContent = '請先選擇本機下載資料夾。'
      return
    }
    const permission = prompt
      ? await directory.requestPermission({ mode: 'readwrite' })
      : await directory.queryPermission({ mode: 'readwrite' })
    if (permission !== 'granted') {
      status.textContent = '請點「授權並開始／重試下載」允許寫入資料夾。'
      return
    }
    const job = await getJob(id)
    if (!job) throw new Error('找不到下載工作，請返回 X 再次下載。')
    if (job.state === 'complete') {
      status.textContent = `已完成：${job.filename}`
      start.disabled = true
      return
    }
    busy = true
    choose.disabled = true
    start.disabled = true
    cancel.disabled = false
    const response = (await Browser.runtime.sendMessage({
      action: 'nassav:directory:start',
      id,
    })) as { ok?: boolean; error?: string }
    if (!response?.ok) throw new Error(response?.error || '無法啟動下載。')
    controller = new AbortController()
    const size = await writeMedia(directory, job, controller.signal, bytes => {
      status.textContent = `正在儲存 ${job.filename}：${(bytes / 1048576).toFixed(1)} MB`
    })
    const completed = (await Browser.runtime.sendMessage({
      action: 'nassav:directory:complete',
      id,
      fileSize: size,
    })) as { ok?: boolean }
    if (!completed?.ok)
      throw new Error('檔案已儲存，但紀錄更新失敗，請檢查資料夾。')
    status.textContent = `已完成：${job.filename}`
  } catch (error) {
    status.textContent = error instanceof Error ? error.message : String(error)
    await Browser.runtime
      .sendMessage({
        action: 'nassav:directory:failed',
        id,
        error: status.textContent,
      })
      .catch(() => undefined)
  } finally {
    busy = false
    choose.disabled = false
    start.disabled = false
    cancel.disabled = true
  }
}

choose.onclick = async () => {
  try {
    directory = await chooseDirectory()
    folder.textContent = `下載資料夾：${directory.name}`
    await run(false)
  } catch (error) {
    status.textContent = error instanceof Error ? error.message : String(error)
  }
}
start.onclick = () => {
  void run(true)
}
cancel.onclick = () => controller?.abort()
window.addEventListener('beforeunload', event => {
  if (busy) {
    event.preventDefault()
    event.returnValue = ''
  }
})
void getDirectory()
  .then(handle => {
    directory = handle
    folder.textContent = handle
      ? `下載資料夾：${handle.name}`
      : '尚未選取資料夾'
    return run(false)
  })
  .catch(error => {
    status.textContent = String(error)
  })

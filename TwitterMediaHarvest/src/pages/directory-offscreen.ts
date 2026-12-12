import Browser from 'webextension-polyfill'

const worker = new Worker('directory-worker.js')
Browser.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  const request = message as { target?: string; id?: number }
  if (request?.target === 'nassav-directory-offscreen') {
    worker.postMessage(request.id)
    sendResponse({ ok: true })
  }
  return true
})
worker.onmessage = event => {
  void Browser.runtime.sendMessage(event.data)
}

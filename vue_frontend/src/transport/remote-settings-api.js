export function desktopRemoteBridge(win = window) {
  try {
    return win.nassavDesktop || (win.parent !== win ? win.parent.nassavDesktop : null)
  } catch {
    return null
  }
}

export async function remoteSettingsRequest(action, payload = {}, win = window) {
  const bridge = desktopRemoteBridge(win)
  if (!bridge?.remote)
    throw new Error('此功能需要更新後的 Nyxia 桌面版；網頁版仍可透過原有配對頁連線')
  return bridge.remote(action, payload)
}

export const remoteStatusLabel = (status) =>
  ({
    stopped: '未啟用',
    starting: '正在啟動',
    online: '信令在線',
    error: '服務異常',
    suspended: '系統休眠，連線已停止',
  })[status] || '狀態尚未取得'

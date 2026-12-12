import { contextBridge, ipcRenderer } from 'electron'

contextBridge.exposeInMainWorld('nyxiaRemoteHost', {
  state(value: string): void {
    ipcRenderer.send('desktop:remote-host-state', value)
  },
  result(id: string, value: unknown): void {
    ipcRenderer.send('desktop:remote-host-result', id, value)
  },
  onCommand(
    callback: (command: { id: string; action: string; payload: unknown }) => void
  ): () => void {
    const listener = (
      _event: Electron.IpcRendererEvent,
      command: { id: string; action: string; payload: unknown }
    ): void => callback(command)
    ipcRenderer.on('desktop:remote-host-command', listener)
    return () => ipcRenderer.removeListener('desktop:remote-host-command', listener)
  },
})

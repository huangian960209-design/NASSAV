import assert from 'node:assert/strict'
import test from 'node:test'
import { trustedRemoteSender } from '../src/main/remote-integration.js'

test('remote settings IPC accepts only the exact live main window and its top frame', () => {
  const frame = {},
    webContents = { mainFrame: frame }
  const window = { isDestroyed: () => false, webContents }
  const event = { sender: webContents, senderFrame: frame }
  type Sender = Parameters<typeof trustedRemoteSender>[0]
  type Window = Parameters<typeof trustedRemoteSender>[1]
  assert.equal(trustedRemoteSender(event as Sender, window as Window), true)
  assert.equal(
    trustedRemoteSender({ ...event, senderFrame: {} } as Sender, window as Window),
    false
  )
  assert.equal(trustedRemoteSender({ ...event, sender: {} } as Sender, window as Window), false)
  assert.equal(trustedRemoteSender(event as Sender, null), false)
  assert.equal(
    trustedRemoteSender(event as Sender, { ...window, isDestroyed: () => true } as Window),
    false
  )
})

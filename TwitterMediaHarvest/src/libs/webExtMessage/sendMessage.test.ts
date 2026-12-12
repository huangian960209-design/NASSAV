import { CheckDownloadHistoryMessage } from './messages'
import { sendMessage } from './sendMessage'
import { runtime } from 'webextension-polyfill'

describe('runtime message failures', () => {
  afterEach(() => jest.restoreAllMocks())

  it.each([
    ['invalidated context', new Error('Extension context invalidated.')],
    ['disconnected worker', new Error('Could not establish connection.')],
  ])('returns an error response for %s', async (_name, error) => {
    jest.spyOn(runtime, 'sendMessage').mockRejectedValue(error)
    await expect(
      sendMessage(new CheckDownloadHistoryMessage({ tweetId: '1' }))
    ).resolves.toEqual({ status: 'error', reason: String(error) })
  })

  it('handles a context that throws synchronously', async () => {
    jest.spyOn(runtime, 'sendMessage').mockImplementation(() => {
      throw new Error('Extension context invalidated.')
    })
    await expect(
      sendMessage(new CheckDownloadHistoryMessage({ tweetId: '1' }))
    ).resolves.toMatchObject({ status: 'error' })
  })

  it('preserves successful responses', async () => {
    const response = { status: 'ok', payload: { isExist: true } }
    jest.spyOn(runtime, 'sendMessage').mockResolvedValue(response)
    await expect(
      sendMessage(new CheckDownloadHistoryMessage({ tweetId: '1' }))
    ).resolves.toEqual(response)
  })
})

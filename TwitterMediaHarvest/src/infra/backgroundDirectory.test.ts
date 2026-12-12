import { waitForDirectoryJob } from './backgroundDirectory'
import { getJob } from './localDirectory'

jest.mock('./localDirectory', () => ({ getJob: jest.fn() }))
jest.mock('../serviceWorker/backgroundDirectory', () => ({
  enqueueBackgroundDirectory: jest.fn(),
}))

afterEach(() => {
  jest.resetAllMocks()
  jest.useRealTimers()
})

it.each(['queued', 'failed'] as const)(
  'rejects a %s job instead of reporting success',
  async state => {
    jest
      .mocked(getJob)
      .mockResolvedValue({ state, error: 'Permission denied' } as never)
    await expect(waitForDirectoryJob(-1)).rejects.toThrow('Permission denied')
  }
)

it('waits for the file to finish writing', async () => {
  jest.useFakeTimers()
  jest
    .mocked(getJob)
    .mockResolvedValueOnce({ state: 'running' } as never)
    .mockResolvedValueOnce({ state: 'complete' } as never)
  let complete = false
  const result = waitForDirectoryJob(-1).then(() => {
    complete = true
  })
  await Promise.resolve()
  expect(complete).toBe(false)
  await jest.advanceTimersByTimeAsync(1000)
  await result
  expect(complete).toBe(true)
})

import { getJob, saveJob } from '#infra/localDirectory'
import { MockEventPublisher } from '#mocks/eventPublisher'
import { handleDirectoryMessage } from './directoryMessages'
import Browser from 'webextension-polyfill'

describe('directory transfer completion', () => {
  beforeEach(() => {
    jest
      .spyOn(Browser.runtime, 'getURL')
      .mockReturnValue('chrome-extension://test/directory-download.html')
  })
  afterEach(() => jest.restoreAllMocks())
  it('rejects completion from content scripts', async () => {
    const publisher = new MockEventPublisher()
    const response = await handleDirectoryMessage(
      { action: 'nassav:directory:complete', id: -5, fileSize: 4 },
      { id: Browser.runtime.id, url: 'https://x.com/home' },
      publisher
    )
    expect(response.ok).toBe(false)
  })
  it('only marks complete after streaming succeeds, and ignores duplicate completion', async () => {
    const publisher = new MockEventPublisher()
    const publish = jest
      .spyOn(publisher, 'publish')
      .mockResolvedValue(undefined)
    const sender = {
      id: Browser.runtime.id,
      url: 'chrome-extension://test/directory-download.html#-5',
    }
    await saveJob({
      id: -5,
      url: 'https://pbs.twimg.com/a.jpg',
      filename: 'a.jpg',
      fileSize: 0,
      state: 'queued',
      tracked: true,
    })
    await handleDirectoryMessage(
      { action: 'nassav:directory:start', id: -5 },
      sender,
      publisher
    )
    expect(publish).not.toHaveBeenCalled()
    const complete = {
      action: 'nassav:directory:complete',
      id: -5,
      fileSize: 4,
    }
    expect((await handleDirectoryMessage(complete, sender, publisher)).ok).toBe(
      true
    )
    expect((await getJob(-5))?.fileSize).toBe(4)
    expect(publish).toHaveBeenCalledTimes(1)
    expect((await handleDirectoryMessage(complete, sender, publisher)).ok).toBe(
      false
    )
    expect(publish).toHaveBeenCalledTimes(1)
  })
})

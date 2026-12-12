/**
 * @jest-environment jsdom
 */
import { sendMessage } from '#libs/webExtMessage'
import { getTweetInfoFromArticleChildElement } from './article'
import { ButtonStatus, makeButtonListener } from './button'

jest.mock('#libs/webExtMessage', () => ({
  CheckDownloadHistoryMessage: jest.fn(),
  DownloadTweetMediaMessage: jest.fn(),
  sendMessage: jest.fn(),
}))
jest.mock('./article', () => ({
  getTweetInfoFromArticleChildElement: jest.fn(),
}))

const flush = () => new Promise(resolve => setTimeout(resolve, 0))

describe('download button', () => {
  beforeEach(() => {
    document.body.innerHTML = '<button class="harvester"><span></span></button>'
    jest.mocked(getTweetInfoFromArticleChildElement).mockReturnValue({
      value: { mapBy: jest.fn(() => ({ tweetId: '1' })) },
      error: undefined,
    } as never)
  })

  afterEach(() => {
    jest.resetAllMocks()
    document.body.innerHTML = ''
  })

  it('shows an error instead of spinning forever when messaging fails', async () => {
    jest
      .mocked(sendMessage)
      .mockRejectedValue(new Error('Extension context invalidated.'))
    const button = makeButtonListener(
      document.querySelector<HTMLElement>('.harvester')!
    )
    jest.spyOn(console, 'error').mockImplementation()

    button.querySelector('span')!.click()
    await flush()

    expect(button).toHaveClass(ButtonStatus.Error)
    expect(button).not.toHaveClass(ButtonStatus.Downloading)
    expect(button).toHaveAttribute(
      'title',
      '擴充功能已更新，請重新整理 X 頁面後再試。'
    )
  })
})

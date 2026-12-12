import BrowserDownloadDispatched from '#domain/events/BrowserDownloadDispatched'
import BrowserDownloadIsFailed from '#domain/events/BrowserDownloadFailed'
import { DownloadTarget } from '#domain/valueObjects/downloadTarget'
import { TweetInfo } from '#domain/valueObjects/tweetInfo'
import * as background from '#infra/backgroundDirectory'
import { getEventPublisher } from '#infra/eventPublisher'
import { getJob } from '#infra/localDirectory'
import { BrowserDownloadMediaFile } from './browserDownloadMediaFile'
import { faker } from '@faker-js/faker/locale/en'
import { downloads, tabs } from 'webextension-polyfill'

const generateDownloadTarget = () =>
  new DownloadTarget({
    filename: faker.system.fileName(),
    url: faker.internet.url(),
  })

afterEach(() => jest.resetAllMocks())
beforeEach(() => {
  Object.assign(global, { __FIREFOX__: true })
})
afterAll(() => {
  Object.assign(global, { __FIREFOX__: false })
})

it('queues Chromium media in the background without opening tabs', async () => {
  Object.assign(global, { __FIREFOX__: false })
  const publish = jest
    .spyOn(getEventPublisher(), 'publish')
    .mockResolvedValue(undefined)
  const dispatch = jest
    .spyOn(background, 'dispatchDirectoryJob')
    .mockImplementation(async id => {
      expect((await getJob(id))?.filename).toBe('image.jpg')
      expect(publish).toHaveBeenCalledWith(
        expect.any(BrowserDownloadDispatched)
      )
    })
  const useCase = new BrowserDownloadMediaFile(
    new TweetInfo({ screenName: 'test', tweetId: '123' }),
    true
  )
  await useCase.process({
    target: new DownloadTarget({
      filename: 'image.jpg',
      url: 'https://pbs.twimg.com/media/image.jpg',
    }),
  })
  expect(useCase.isOk).toBe(true)
  expect(dispatch).toHaveBeenCalledTimes(1)
  expect(tabs.create).not.toHaveBeenCalled()
  expect(downloads.download).not.toHaveBeenCalled()
  publish.mockRestore()
})

it('can download target file and emit browser download event', async () => {
  const mockDownload = jest.spyOn(downloads, 'download').mockResolvedValue(1)
  const tweetInfo = new TweetInfo({
    screenName: 'someone',
    tweetId: '1145141919810',
  })
  const useCase = new BrowserDownloadMediaFile(tweetInfo, false)

  const targets = faker.helpers.multiple(generateDownloadTarget, {
    count: faker.number.int({ min: 1, max: 20 }),
  })

  await Promise.all(targets.map(target => useCase.process({ target })))

  expect(mockDownload).toHaveBeenCalledTimes(targets.length)
  expect(useCase.events.length).toBe(targets.length)
  expect(
    useCase.events.every(event => event instanceof BrowserDownloadDispatched)
  ).toBeTruthy()
})

it('can emit internal error event when the browser download api has error', async () => {
  const mockDownload = jest
    .spyOn(downloads, 'download')
    .mockResolvedValue(undefined as unknown as number)
  const tweetInfo = new TweetInfo({
    screenName: 'someone',
    tweetId: '1145141919810',
  })
  const useCase = new BrowserDownloadMediaFile(tweetInfo, false)

  const targets = faker.helpers.multiple(generateDownloadTarget, {
    count: faker.number.int({ min: 1, max: 20 }),
  })

  await Promise.all(targets.map(target => useCase.process({ target })))

  expect(mockDownload).toHaveBeenCalledTimes(targets.length)
  expect(useCase.events.length).toBe(targets.length)
  expect(
    useCase.events.every(event => event instanceof BrowserDownloadIsFailed)
  ).toBeTruthy()
})

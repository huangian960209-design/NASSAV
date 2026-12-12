/**
 * @jest-environment jsdom
 */
import TwitterMediaObserver from './TwitterMediaObserver'

jest.mock('../core', () => ({ __esModule: true, default: jest.fn() }))

describe('TwitterMediaObserver', () => {
  afterEach(() => {
    jest.restoreAllMocks()
    document.body.innerHTML = ''
    document.head.innerHTML = ''
  })

  it('registers every page observer once', () => {
    const observer = new TwitterMediaObserver()
    const observeHead = jest.spyOn(observer, 'observeHead').mockImplementation()
    const observeModal = jest
      .spyOn(observer, 'observeModal')
      .mockImplementation()
    const observeStream = jest
      .spyOn(observer, 'observeStream')
      .mockImplementation()
    const observeTimeline = jest
      .spyOn(observer, 'observeTimeline')
      .mockImplementation()

    observer.observeAll()

    expect(observeHead).toHaveBeenCalledTimes(1)
    expect(observeModal).toHaveBeenCalledTimes(1)
    expect(observeStream).toHaveBeenCalledTimes(1)
    expect(observeTimeline).toHaveBeenCalledTimes(1)
  })

  it('does not create an observer when the timeline is absent', () => {
    const mutationObserver = jest.spyOn(global, 'MutationObserver')

    new TwitterMediaObserver().observeTimeline()

    expect(mutationObserver).not.toHaveBeenCalled()
  })

  it('observes the timeline when it is available', () => {
    document.body.innerHTML = `
      <div data-testid="primaryColumn">
        <section aria-label="Timeline"></section>
      </div>
    `

    const observer = new TwitterMediaObserver()
    observer.observeTimeline()

    expect(document.querySelector('[aria-label="Timeline"]')).toHaveAttribute(
      'data-harvest-observe-id',
      'Timeline'
    )
  })
})

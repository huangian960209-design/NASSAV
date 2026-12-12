/**
 * @jest-environment jsdom
 */
import { MockFeatureSettingsRepository } from '#mocks/repositories/fetureSettings'
import FeatureOptions from './FeatureOptions'
import { queryAllByTestId, render } from '@testing-library/react'
import 'core-js/stable/structured-clone'
import React from 'react'

describe('unit test for FeatureOptions component', () => {
  const featureSettingsRepo = new MockFeatureSettingsRepository()

  afterAll(() => {
    jest.resetAllMocks()
    jest.restoreAllMocks()
  })

  it('can render properly', async () => {
    const { container, unmount } = render(
      <FeatureOptions featureSettingsRepo={featureSettingsRepo} />
    )

    expect(
      queryAllByTestId(container, new RegExp(/.*-feature-switch$/))
    ).toHaveLength(3)
    expect(container).toMatchSnapshot()

    unmount()
  })

  it('shows a thumbnail folder picker when video thumbnails are enabled', async () => {
    jest.spyOn(featureSettingsRepo, 'get').mockResolvedValue({
      autoRevealNsfw: false,
      keyboardShortcut: false,
      includeVideoThumbnail: true,
    })
    const view = render(
      <FeatureOptions featureSettingsRepo={featureSettingsRepo} />
    )
    expect(await view.findByText('影片縮圖儲存資料夾')).toBeDefined()
    expect(view.getByRole('button', { name: '選擇縮圖資料夾' })).toBeDefined()
    view.unmount()
  })
})

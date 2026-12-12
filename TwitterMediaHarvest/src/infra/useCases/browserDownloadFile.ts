/*
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/.
 */
import type {
  DownloadFileCommand,
  DownloadFileUseCase,
} from '#domain/useCases/downloadFile'
import { dispatchDirectoryJob } from '#infra/backgroundDirectory'
import {
  newDirectoryJobId,
  saveJob,
  validateMediaUrl,
} from '#infra/localDirectory'
import { downloadConfigToBrowserDownloadOptions } from '#mappers/downloadConfig'
import { toError } from 'fp-ts/lib/Either'
import Browser from 'webextension-polyfill'

export class BrowserDownloadFile implements DownloadFileUseCase {
  async process(command: DownloadFileCommand): Promise<UnsafeTask> {
    const props = command.target.mapBy(value => value)
    if (
      !__FIREFOX__ &&
      /^https:\/\/(pbs|video)\.twimg\.com\//.test(props.url)
    ) {
      try {
        validateMediaUrl(props.url)
        const id = newDirectoryJobId()
        await saveJob({
          id,
          filename: props.filename,
          url: props.url,
          fileSize: 0,
          state: 'queued',
          destination: props.destination,
        })
        await dispatchDirectoryJob(id)
        return undefined
      } catch (error) {
        return toError(error)
      }
    }
    const downloadId = await Browser.downloads.download(
      downloadConfigToBrowserDownloadOptions(command.target)
    )

    if (!downloadId) return toError(Browser.runtime.lastError)
  }
}

import { Client, ClientUUID } from '#domain/entities/client'
import type { IClientRepository } from '#domain/repositories/client'
import { UsageStatistics } from '#domain/valueObjects/usageStatistics'
import type { IStorageProxy } from '#libs/storageProxy'
import type { V4Statistics } from '#schema'
import { toSuccessResult } from '#utils/result'

// A standalone build has no upstream registration or uninstall tracking service.
class LocalClient extends Client {
  override get uninstallUrl() {
    return ''
  }

  override get shouldSync() {
    return false
  }
}

export class LocalClientRepository implements IClientRepository {
  constructor(readonly storage: IStorageProxy<V4Statistics>) {}

  async get(): AsyncResult<Client> {
    const stats = await this.storage.getItemByDefaults({
      downloadCount: 0,
      trafficUsage: 0,
    })
    return toSuccessResult(
      new LocalClient(new ClientUUID('nassav-local'), {
        syncToken: '',
        uninstallCode: '',
        syncedAt: Date.now(),
        usageStatistics: new UsageStatistics(stats),
      })
    )
  }

  async sync(_client: Client): Promise<UnsafeTask> {
    return undefined
  }
}

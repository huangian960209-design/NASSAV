import { InMemoryStorageProxy } from '#mocks/storageProxy'
import type { V4Statistics } from '#schema'
import { LocalClientRepository } from './localClient'

describe('standalone client', () => {
  it.each([
    {
      name: 'fresh installation',
      stats: { downloadCount: 0, trafficUsage: 0 },
    },
    {
      name: 'existing installation',
      stats: { downloadCount: 12, trafficUsage: 4096 },
    },
  ])(
    'keeps local statistics for $name without cloud registration',
    async ({ stats }) => {
      const storage = new InMemoryStorageProxy<V4Statistics>(stats)
      const repo = new LocalClientRepository(storage)
      const result = await repo.get()
      expect(result.error).toBeUndefined()
      const client = result.value!
      expect(client.shouldSync).toBe(false)
      expect(client.uninstallUrl).toBe('')
      expect(client.usageStatistics.mapBy(value => value)).toEqual(stats)
      expect(await repo.sync(client)).toBeUndefined()
      expect(await storage.getItemByDefaults(stats)).toEqual(stats)
    }
  )
})

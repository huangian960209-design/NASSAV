// Usage: node desktop/scripts/repair-storage-api.mjs [--apply]
// Deploy only the missing storage API definitions; retain other desktop features.
import { copyFile, readFile, writeFile, access } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const desktop = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const source = path.join(desktop, '../django_backend/nassav')
const { version } = JSON.parse(await readFile(path.join(desktop, 'package.json'), 'utf8'))
const roots = [
  path.join(desktop, 'build/native-runtime/backend/app/nassav'),
  path.join(desktop, 'release/win-unpacked/resources/runtime/backend/app/nassav'),
  path.join(desktop, 'release-caption-fixed/win-unpacked/resources/runtime/backend/app/nassav'),
]
if (process.env.LOCALAPPDATA) roots.push(path.join(process.env.LOCALAPPDATA, 'NASSAV/runtime', version, 'backend/app/nassav'))
const views = await readFile(path.join(source, 'views.py'), 'utf8')
const block = views.slice(views.indexOf('class StorageStatsView('), views.indexOf('def _serialize_resource_obj('))
const imports = views.slice(views.indexOf('from .storage_paths import ('), views.indexOf('from .utils import ('))
if (!block.includes('class StoragePathsView') || !imports.includes('storage_stats')) throw new Error('Storage API source missing')
for (const root of roots) {
  for (const filename of ['views.py', 'urls.py']) {
    const target = path.join(root, filename)
    let before
    try { before = await readFile(target, 'utf8') } catch (error) {
      if (error.code === 'ENOENT') continue
      throw error
    }
    let after = before
    if (filename === 'views.py' && !before.includes('class StorageStatsView(')) {
      after = imports + before + '\n\n' + block
    }
    if (filename === 'urls.py' && !before.includes('"api/storage/stats"')) {
      after = before.replace('urlpatterns = [', 'urlpatterns = [\n    path("api/storage/stats", views.StorageStatsView.as_view(), name="storage-stats"),\n    path("api/storage/paths", views.StoragePathsView.as_view(), name="storage-paths"),')
    }
    if (after === before) continue
    if (process.argv.includes('--apply')) {
      const backup = `${target}.before-storage-fix`
      try { await access(backup) } catch { await copyFile(target, backup) }
      await writeFile(target, after)
    }
    console.log(`${process.argv.includes('--apply') ? 'Updated' : 'Would update'} ${target}`)
  }
}

// Synchronize the storage summary while preserving other packaged features.
import { copyFile, readFile, readdir, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const runtimes = [
  path.join(root, 'desktop/build/native-runtime'),
  path.join(root, 'desktop/release/win-unpacked/resources/runtime'),
  path.join(root, 'desktop/release-caption-fixed/win-unpacked/resources/runtime'),
  'C:/Users/huang/AppData/Local/NASSAV/runtime/0.2.0',
]
for (const runtime of runtimes) {
  await copyFile(path.join(root, 'django_backend/nassav/storage_stats.py'),
    path.join(runtime, 'backend/app/nassav/storage_stats.py'))
  const dist = path.join(runtime, 'frontend/dist')
  const assets = path.join(dist, 'assets')
  const files = (await readdir(assets)).filter(name => name.endsWith('.js'))
  const marker = '-storage20261126'
  const mapping = new Map(files.filter(name => !name.includes(marker))
    .map(name => [name, name.replace(/\.js$/, `${marker}.js`)]))
  function rewrite(text) {
    text = text.replace(/(\{label:"影片總容量",value:`\$\{(\w+)\.value\.video_total_gb\} GB`,hint:`\$\{\2\.value\.video_file_count\} 個檔案`\}),/g,
      (_, card, variable) => `${card},{label:"X 影片總容量",value:\`\${${variable}.value.xvideo_total_gb??0} GB\`,hint:\`\${${variable}.value.xvideo_file_count??0} 個檔案\`},`)
    text = text.replaceAll('grid gap-4 lg:grid-cols-3 sm:grid-cols-2 mb-8',
      'grid gap-4 xl:grid-cols-4 sm:grid-cols-2 mb-8')
    for (const [oldName, newName] of mapping) text = text.split(oldName).join(newName)
    return text
  }
  for (const [oldName, newName] of mapping) {
    await writeFile(path.join(assets, newName), rewrite(await readFile(path.join(assets, oldName), 'utf8')))
  }
  const index = path.join(dist, 'index.html')
  await writeFile(index, rewrite(await readFile(index, 'utf8')))
  console.log(`Updated storage summary: ${runtime}`)
}

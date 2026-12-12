// Usage: node desktop/scripts/repair-xvideo-caption.mjs [--apply]
// Repair the legacy desktop bundle without replacing unrelated packaged features.
import { readdir, readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const desktop = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const { version } = JSON.parse(await readFile(path.join(desktop, 'package.json'), 'utf8'))
const roots = [
  path.join(desktop, 'build/native-runtime/frontend/dist/assets'),
  path.join(desktop, 'release/win-unpacked/resources/runtime/frontend/dist/assets'),
]
if (process.env.LOCALAPPDATA) {
  roots.push(path.join(process.env.LOCALAPPDATA, 'NASSAV/runtime', version, 'frontend/dist/assets'))
}
const apply = process.argv.includes('--apply')
const refresh = process.argv.includes('--refresh-assets')
let count = 0
for (const root of roots) {
  let files
  try {
    files = await readdir(root)
  } catch (error) {
    if (error.code === 'ENOENT') continue
    throw error
  }
  for (const name of files.filter(name => /^XVideoDetailView-.*\.js$/.test(name))) {
    const filename = path.join(root, name)
    const before = await readFile(filename, 'utf8')
    const after = before.replace(
      /\b([A-Za-z_$][\w$]*)\.title_customized&&\1\.title\|\|""/g,
      '$1.title||""'
    )
    if (before === after) continue
    if (apply) await writeFile(filename, after, 'utf8')
    console.log(`${apply ? 'Repaired' : 'Would repair'} ${filename}`)
    count++
  }
  // The gateway serves JS as immutable. Every importer must get a new URL too.
  if (apply && refresh) {
    const marker = '-caption20261126'
    const names = files.filter(name => name.endsWith('.js') && !name.includes(marker))
    const mapping = new Map(names.map(name => [name, name.replace(/\.js$/, `${marker}.js`)]))
    const rewrite = text => {
      for (const [oldName, newName] of mapping) text = text.split(oldName).join(newName)
      return text
    }
    for (const [oldName, newName] of mapping) {
      await writeFile(path.join(root, newName), rewrite(await readFile(path.join(root, oldName), 'utf8')))
    }
    const index = path.join(root, '..', 'index.html')
    await writeFile(index, rewrite(await readFile(index, 'utf8')))
    console.log(`Refreshed immutable asset URLs in ${root}`)
  }
}
console.log(`${count} legacy bundles ${apply ? 'repaired' : 'identified'}.`)

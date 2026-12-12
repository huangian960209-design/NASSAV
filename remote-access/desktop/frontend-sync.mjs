import { createHash } from 'node:crypto'
import { copyFile, mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { preparePublicBundle, verifyPublicBundle } from './publish.mjs'

export async function syncRemoteFrontend(source, target, stagingRoot) {
  if (path.resolve(source) === path.resolve(target)) return false
  const html = await readFile(path.join(source, 'index.html'))
  const page = await readFile(path.join(source, 'insights-addon/remote-settings.html'))
  const version = createHash('sha256').update(html).update(page).digest('hex')
  const marker = path.join(target, '.nyxia-remote-frontend')
  try {
    if ((await readFile(marker, 'utf8')) === version) {
      await readFile(path.join(target, 'insights-addon/remote-settings.html'))
      return false
    }
  } catch {
    /* First upgrade or missing resources. */
  }
  const bundle = await preparePublicBundle(source, stagingRoot)
  try {
    await verifyPublicBundle(bundle)
    await mkdir(target, { recursive: true })
    try {
      await writeFile(
        path.join(target, 'remote-settings-base-index.html'),
        await readFile(path.join(target, 'index.html')),
        { flag: 'wx' }
      )
    } catch (error) {
      if (!['EEXIST', 'ENOENT'].includes(error.code)) throw error
    }
    for (const name of bundle.entries) {
      if (name === 'index.html') continue
      await mkdir(path.dirname(path.join(target, name)), { recursive: true })
      await copyFile(path.join(bundle.directory, name), path.join(target, name))
    }
    const temporary = path.join(target, '.nyxia-index.tmp')
    await copyFile(path.join(bundle.directory, 'index.html'), temporary)
    await rename(temporary, path.join(target, 'index.html'))
    await writeFile(marker, version)
    return true
  } finally {
    if (!path.resolve(bundle.directory).startsWith(path.resolve(stagingRoot) + path.sep))
      throw new Error('Unsafe frontend staging path')
    await rm(bundle.directory, { recursive: true, force: true })
  }
}

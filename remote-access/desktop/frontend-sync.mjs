import { randomUUID } from 'node:crypto'
import { mkdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { listPublicAssets } from './publish.mjs'

async function readExisting(file) {
  try {
    return await readFile(file)
  } catch (error) {
    if (error.code !== 'ENOENT') throw error
    return null
  }
}

async function statExisting(file) {
  try {
    return await stat(file)
  } catch (error) {
    if (error.code !== 'ENOENT') throw error
    return null
  }
}

export async function syncRemoteFrontend(source, target) {
  if (path.resolve(source) === path.resolve(target)) return false
  const { root, files } = await listPublicAssets(source)
  const settings = 'insights-addon/remote-settings.html'
  if (!files.some(({ name }) => name === settings)) throw new Error('缺少遠端設定頁面')
  const directories = new Set(files.map(({ name }) => path.dirname(path.join(target, name))))
  for (const directory of directories) await mkdir(directory, { recursive: true })

  let changed = false
  async function syncFile(name, isEntry = false) {
    const sourceFile = path.join(root, name)
    const file = path.join(target, name)
    if (!isEntry) {
      const [sourceStat, targetStat] = await Promise.all([
        stat(sourceFile),
        statExisting(file),
      ])
      if (targetStat && targetStat.isFile() && targetStat.size === sourceStat.size) return
    }
    const [content, previous] = await Promise.all([
      readFile(sourceFile),
      readExisting(file),
    ])
    if (previous && content.equals(previous)) return
    if (name === 'index.html' && previous) {
      try {
        await writeFile(path.join(target, 'remote-settings-base-index.html'), previous, { flag: 'wx' })
      } catch (error) {
        if (error.code !== 'EEXIST') throw error
      }
    }
    const temporary = path.join(path.dirname(file), randomUUID() + '.tmp')
    try {
      await writeFile(temporary, content, { flag: 'wx' })
      await rename(temporary, file)
      changed = true
    } finally {
      await rm(temporary, { force: true })
    }
  }

  // Bound concurrent reads and publish entry points only after their assets.
  const entries = ['insights-addon/remote.html', settings, 'sw.js', 'index.html']
  const assets = files.filter(({ name }) => !entries.includes(name))
  for (let i = 0; i < assets.length; i += 32)
    await Promise.all(assets.slice(i, i + 32).map(({ name }) => syncFile(name, false)))
  for (const name of entries) await syncFile(name, true)
  return changed
}

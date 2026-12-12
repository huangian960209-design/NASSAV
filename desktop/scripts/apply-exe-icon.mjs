import { access, copyFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { rcedit } from 'rcedit'

const scriptDir = path.dirname(fileURLToPath(import.meta.url))
const projectDir = path.resolve(scriptDir, '..')
const icoPath = path.join(projectDir, 'build', 'icon.ico')
const unpackedExe = path.join(projectDir, 'release', 'win-unpacked', 'NASSAV.exe')
const unpackedIcon = path.join(projectDir, 'release', 'win-unpacked', 'resources', 'icon.ico')

async function exists(filePath) {
  try {
    await access(filePath)
    return true
  } catch {
    return false
  }
}

if (!(await exists(icoPath))) {
  console.error(`Missing ${icoPath}. Run "pnpm run icon" first.`)
  process.exit(1)
}

if (await exists(unpackedExe)) {
  await rcedit(unpackedExe, { icon: icoPath })
  console.log(`Updated embedded icon: ${unpackedExe}`)
}

if (await exists(path.dirname(unpackedIcon))) {
  await copyFile(icoPath, unpackedIcon)
  console.log(`Updated runtime icon: ${unpackedIcon}`)
}

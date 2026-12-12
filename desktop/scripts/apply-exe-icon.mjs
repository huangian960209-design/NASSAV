import { access, copyFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { rcedit } from 'rcedit'

const scriptDir = path.dirname(fileURLToPath(import.meta.url))
const projectDir = path.resolve(scriptDir, '..')
const icoPath = path.join(projectDir, 'build', 'icon.ico')
const unpackedExe = path.join(projectDir, 'release', 'win-unpacked', 'Nyxia.exe')
const legacyUnpackedExe = path.join(projectDir, 'release', 'win-unpacked', 'NASSAV.exe')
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

const targetExe = (await exists(unpackedExe))
  ? unpackedExe
  : (await exists(legacyUnpackedExe))
    ? legacyUnpackedExe
    : null
if (targetExe) {
  await rcedit(targetExe, { icon: icoPath })
  console.log(`Updated embedded icon: ${targetExe}`)
}

if (await exists(path.dirname(unpackedIcon))) {
  await copyFile(icoPath, unpackedIcon)
  console.log(`Updated runtime icon: ${unpackedIcon}`)
}

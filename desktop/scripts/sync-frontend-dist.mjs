import { existsSync } from 'node:fs'
import { cp, mkdir, rm } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { readFile } from 'node:fs/promises'
import { assertCompleteFrontend } from './frontend-replacement-guard.mjs'

const scriptDir = path.dirname(fileURLToPath(import.meta.url))
const desktopDir = path.resolve(scriptDir, '..')
const repoRoot = path.resolve(desktopDir, '..')
const frontendDist = path.join(repoRoot, 'vue_frontend', 'dist')
const packageJson = JSON.parse(await readFile(path.join(desktopDir, 'package.json'), 'utf8'))
const version = packageJson.version

const targets = [
  path.join(desktopDir, 'build', 'native-runtime', 'frontend', 'dist'),
  path.join(desktopDir, 'release', 'win-unpacked', 'resources', 'runtime', 'frontend', 'dist'),
]

function safeExists(targetPath) {
  try {
    return existsSync(targetPath)
  } catch {
    return false
  }
}

const localAppData = process.env.LOCALAPPDATA
if (localAppData) {
  targets.push(path.join(localAppData, 'NASSAV', 'runtime', version, 'frontend', 'dist'))
  for (const appName of ['Nyxia', 'NASSAV']) {
    const installedRuntimeDir = path.join(localAppData, 'Programs', appName, 'resources', 'runtime')
    if (safeExists(installedRuntimeDir)) {
      targets.push(path.join(installedRuntimeDir, 'frontend', 'dist'))
    }
  }
}

await assertCompleteFrontend(frontendDist)

for (const target of targets) {
  await rm(target, { recursive: true, force: true })
  await mkdir(path.dirname(target), { recursive: true })
  await cp(frontendDist, target, { recursive: true })
  console.log(`Synced frontend dist -> ${target}`)
}

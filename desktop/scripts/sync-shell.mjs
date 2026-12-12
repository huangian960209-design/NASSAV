import { existsSync, realpathSync } from 'node:fs'
import { copyFile, cp, mkdir, mkdtemp, readFile, rm } from 'node:fs/promises'
import { createRequire } from 'node:module'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const startedAt = performance.now()
const scriptDir = path.dirname(fileURLToPath(import.meta.url))
const desktopDir = path.resolve(scriptDir, '..')

const distMainEntry = path.join(desktopDir, 'dist', 'main', 'main.js')
const iconPath = path.join(desktopDir, 'build', 'icon.ico')
const packageJsonPath = path.join(desktopDir, 'package.json')

if (!existsSync(distMainEntry)) {
  console.error(`Missing ${distMainEntry}. Run "corepack pnpm run build" first.`)
  process.exit(1)
}

if (!existsSync(iconPath)) {
  console.error(`Missing ${iconPath}. Run "corepack pnpm run icon" first.`)
  process.exit(1)
}

function loadAsar() {
  const ebPkg = realpathSync(path.join(desktopDir, 'node_modules', 'electron-builder', 'package.json'))
  const ebReq = createRequire(ebPkg)
  const ablPkg = realpathSync(ebReq.resolve('app-builder-lib/package.json'))
  const ablReq = createRequire(ablPkg)
  return ablReq('@electron/asar')
}

function safeExists(targetPath) {
  try {
    return existsSync(targetPath)
  } catch {
    return false
  }
}

function collectTargets() {
  const candidateResourceDirs = [
    path.join(desktopDir, 'release', 'win-unpacked', 'resources'),
  ]

  const localAppData = process.env.LOCALAPPDATA
  if (localAppData) {
    candidateResourceDirs.push(
      path.join(localAppData, 'Programs', 'Nyxia', 'resources'),
      path.join(localAppData, 'Programs', 'NASSAV', 'resources')
    )
  }

  return candidateResourceDirs
    .filter((dir) => safeExists(dir))
    .map((dir) => path.join(dir, 'app.asar'))
}

async function copyProductionDependencies(stageDir, rootPkgJsonPath) {
  const rootPkg = JSON.parse(await readFile(rootPkgJsonPath, 'utf8'))
  const queue = Object.keys(rootPkg.dependencies ?? {}).map((name) => ({
    name,
    parentPkgPath: rootPkgJsonPath,
  }))
  const copied = new Set()

  while (queue.length > 0) {
    const { name, parentPkgPath } = queue.shift()
    if (copied.has(name)) {
      continue
    }
    copied.add(name)

    const parentReq = createRequire(parentPkgPath)
    const depPkgJsonPath = realpathSync(parentReq.resolve(`${name}/package.json`))
    const depRoot = path.dirname(depPkgJsonPath)
    const targetDir = path.join(stageDir, 'node_modules', ...name.split('/'))

    await mkdir(path.dirname(targetDir), { recursive: true })
    await cp(depRoot, targetDir, {
      recursive: true,
      dereference: true,
      filter: (source) => {
        if (source === depRoot) return true
        const relative = path.relative(depRoot, source)
        return !relative.split(path.sep).includes('node_modules')
      },
    })

    const depPkg = JSON.parse(await readFile(depPkgJsonPath, 'utf8'))
    for (const childDep of Object.keys(depPkg.dependencies ?? {})) {
      if (!copied.has(childDep)) {
        queue.push({ name: childDep, parentPkgPath: depPkgJsonPath })
      }
    }
  }
}

const targets = collectTargets()
if (targets.length === 0) {
  console.error('No target resources directory found (checked release/win-unpacked and %LOCALAPPDATA%\\Programs\\Nyxia|NASSAV).')
  process.exit(1)
}

const asar = loadAsar()
const tempDir = await mkdtemp(path.join(os.tmpdir(), 'nyxia-shell-'))

try {
  const stageDir = path.join(tempDir, 'app')
  const tempAsarPath = path.join(tempDir, 'app.asar')

  await mkdir(path.join(stageDir, 'build'), { recursive: true })
  await copyFile(packageJsonPath, path.join(stageDir, 'package.json'))
  await cp(path.join(desktopDir, 'dist'), path.join(stageDir, 'dist'), { recursive: true })
  await copyFile(iconPath, path.join(stageDir, 'build', 'icon.ico'))
  await copyProductionDependencies(stageDir, packageJsonPath)

  await asar.createPackage(stageDir, tempAsarPath)

  for (const target of targets) {
    try {
      await copyFile(tempAsarPath, target)
      console.log(`Synced app.asar -> ${target}`)
    } catch (error) {
      const code = error && typeof error === 'object' ? error.code : undefined
      if (code === 'EBUSY' || code === 'EPERM') {
        console.error(
          `Failed to overwrite ${target} (${code}): please completely quit Nyxia (including system tray) and try again.`
        )
        process.exitCode = 1
      } else {
        throw error
      }
    }
  }

  const elapsedSeconds = ((performance.now() - startedAt) / 1000).toFixed(2)
  if (!process.exitCode) {
    console.log(`Shell sync completed in ${elapsedSeconds}s.`)
  }
} finally {
  await rm(tempDir, { recursive: true, force: true })
}

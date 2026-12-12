import { existsSync } from 'node:fs'
import { cp, mkdir, readFile, rm } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const scriptDir = path.dirname(fileURLToPath(import.meta.url))
const desktopDir = path.resolve(scriptDir, '..')
const repoRoot = path.resolve(desktopDir, '..')
const backendDir = path.join(repoRoot, 'django_backend')
const packageJson = JSON.parse(
  await readFile(path.join(desktopDir, 'package.json'), 'utf8')
)
const version = packageJson.version

const targets = [
  path.join(desktopDir, 'build', 'native-runtime', 'backend', 'app'),
  path.join(desktopDir, 'release', 'win-unpacked', 'resources', 'runtime', 'backend', 'app'),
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
  targets.push(
    path.join(localAppData, 'NASSAV', 'runtime', version, 'backend', 'app')
  )
  for (const appName of ['Nyxia', 'NASSAV']) {
    const installedRuntimeDir = path.join(localAppData, 'Programs', appName, 'resources', 'runtime')
    if (safeExists(installedRuntimeDir)) {
      targets.push(path.join(installedRuntimeDir, 'backend', 'app'))
    }
  }
}

const entries = [
  'django_project',
  'nassav',
  'manage.py',
  'log_config.py',
  'pyproject.toml',
  'uv.lock',
  'README.md',
]

for (const target of targets) {
  await mkdir(target, { recursive: true })
  for (const entry of entries) {
    const destination = path.join(target, entry)
    await rm(destination, { recursive: true, force: true })
    await cp(path.join(backendDir, entry), destination, {
      recursive: true,
      filter: sourceFilter(path.join(backendDir, entry)),
    })
  }

  const configTarget = path.join(target, 'config')
  await mkdir(configTarget, { recursive: true })
  await cp(
    path.join(backendDir, 'config', 'desktop-config.example.yaml'),
    path.join(configTarget, 'desktop-config.example.yaml')
  )
  console.log(`Synced backend app -> ${target}`)
}

function sourceFilter(sourceRoot) {
  const excluded = new Set([
    '.git',
    '.pytest_cache',
    '.ruff_cache',
    '.venv',
    '__pycache__',
    'tests',
  ])
  return (source) => {
    const relative = path.relative(sourceRoot, source)
    if (!relative) return true
    const segments = relative.split(path.sep)
    const filename = segments.at(-1) ?? ''
    return (
      !segments.some((segment) => excluded.has(segment)) &&
      !filename.endsWith('.pyc') &&
      filename !== '.env' &&
      !filename.startsWith('db.sqlite3')
    )
  }
}

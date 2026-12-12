import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { access, copyFile, cp, mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { assertFrontendReplacement } from './frontend-replacement-guard.mjs'

const scriptDir = path.dirname(fileURLToPath(import.meta.url))
const desktopDir = path.resolve(scriptDir, '..')
const rootDir = path.resolve(desktopDir, '..')
const backendDir = path.join(rootDir, 'django_backend')
const frontendDir = path.join(rootDir, 'vue_frontend')
const stageDir = path.join(desktopDir, 'build', 'native-runtime')
const localAppData = process.env.LOCALAPPDATA
const appData = process.env.APPDATA

if (!localAppData || !appData) {
  throw new Error('LOCALAPPDATA 與 APPDATA 必須存在。')
}

const sources = {
  backendPython:
    process.env.NYXIA_BACKEND_PYTHON_ROOT ??
    process.env.NASSAV_BACKEND_PYTHON_ROOT ??
    path.join(appData, 'uv', 'python', 'cpython-3.12.11-windows-x86_64-none'),
  backendSitePackages: path.join(backendDir, '.venv', 'Lib', 'site-packages'),
  redis:
    process.env.NYXIA_REDIS_ROOT ??
    process.env.NASSAV_REDIS_ROOT ??
    path.join(
      localAppData,
      'Microsoft',
      'WinGet',
      'Packages',
      'taizod1024.redis-windows-fork_Microsoft.Winget.Source_8wekyb3d8bbwe',
      'Redis-8.10.1-Windows-x64-msys2'
    ),
  ffmpeg:
    process.env.NYXIA_FFMPEG_EXE ??
    process.env.NASSAV_FFMPEG_EXE ??
    path.join(
      localAppData,
      'Microsoft',
      'WinGet',
      'Packages',
      'Gyan.FFmpeg_Microsoft.Winget.Source_8wekyb3d8bbwe',
      'ffmpeg-9.0.2-full_build',
      'bin',
      'ffmpeg.exe'
    ),
  byparr:
    process.env.NYXIA_BYPARR_ROOT ??
    process.env.NASSAV_BYPARR_ROOT ??
    path.join(localAppData, 'nassav-dev', 'byparr'),
  byparrPython:
    process.env.NYXIA_BYPARR_PYTHON_ROOT ??
    process.env.NASSAV_BYPARR_PYTHON_ROOT ??
    path.join(localAppData, 'Programs', 'Python', 'Python314'),
  byparrBrowser:
    process.env.NYXIA_BYPARR_BROWSER_CACHE ??
    process.env.NASSAV_BYPARR_BROWSER_CACHE ??
    path.join(localAppData, 'invisible-playwright', 'invisible-playwright', 'Cache'),
}

for (const required of [
  path.join(sources.backendPython, 'python.exe'),
  sources.backendSitePackages,
  path.join(sources.redis, 'redis-server.exe'),
  sources.ffmpeg,
  path.join(backendDir, 'tools', 'N_m3u8DL-RE.exe'),
  path.join(sources.byparr, 'main.py'),
  path.join(sources.byparr, '.venv', 'Lib', 'site-packages'),
  path.join(sources.byparrPython, 'python.exe'),
  sources.byparrBrowser,
]) {
  await assertExists(required)
}

execFileSync('corepack', ['pnpm', 'run', 'build'], {
  cwd: frontendDir,
  stdio: 'inherit',
  shell: process.platform === 'win32',
})

await assertFrontendReplacement(path.join(frontendDir, 'dist'), [path.join(stageDir, 'frontend', 'dist')], process.argv.includes('--replace-from-source'))

await rm(stageDir, { recursive: true, force: true })
await mkdir(stageDir, { recursive: true })

await copyTree(sources.backendPython, path.join(stageDir, 'backend', 'python'))
await copyTree(
  sources.backendSitePackages,
  path.join(stageDir, 'backend', 'python', 'Lib', 'site-packages')
)
await copyBackendApplication()
await mkdir(path.join(stageDir, 'backend', 'app', 'tools'), {
  recursive: true,
})
await copyFile(
  path.join(backendDir, 'tools', 'N_m3u8DL-RE.exe'),
  path.join(stageDir, 'backend', 'app', 'tools', 'N_m3u8DL-RE.exe')
)

await copyTree(sources.redis, path.join(stageDir, 'redis'))
await mkdir(path.join(stageDir, 'tools'), { recursive: true })
await copyFile(sources.ffmpeg, path.join(stageDir, 'tools', 'ffmpeg.exe'))

await copyTree(sources.byparrPython, path.join(stageDir, 'byparr', 'python'))
await copyTree(
  path.join(sources.byparr, '.venv', 'Lib', 'site-packages'),
  path.join(stageDir, 'byparr', 'python', 'Lib', 'site-packages')
)
await cp(sources.byparr, path.join(stageDir, 'byparr', 'app'), {
  recursive: true,
  filter: sourceFilter(sources.byparr),
})
await copyTree(sources.byparrBrowser, path.join(stageDir, 'byparr', 'browser-cache'))

await copyTree(path.join(frontendDir, 'dist'), path.join(stageDir, 'frontend', 'dist'))

const manifest = JSON.parse(
  await readFile(path.join(desktopDir, 'third-party', 'manifest.json'), 'utf8')
)
const verified = []
for (const component of manifest.components) {
  const filename = path.join(stageDir, ...component.probe.split('/'))
  const sha256 = await hashFile(filename)
  if (sha256 !== component.sha256) {
    throw new Error(`${component.name} checksum 不符：預期 ${component.sha256}，實際 ${sha256}`)
  }
  verified.push({ ...component, verifiedSha256: sha256 })
}

await writeFile(
  path.join(stageDir, 'runtime-manifest.json'),
  `${JSON.stringify(
    {
      schemaVersion: 1,
      generatedAt: new Date().toISOString(),
      host: `${os.platform()}-${os.arch()}`,
      components: verified,
    },
    null,
    2
  )}\n`
)
await writeFile(path.join(stageDir, 'THIRD_PARTY_NOTICES.txt'), renderNotices(verified))

smokeRuntime()
console.log(`Native runtime staged at ${stageDir}`)

async function copyBackendApplication() {
  const target = path.join(stageDir, 'backend', 'app')
  await mkdir(target, { recursive: true })
  for (const name of [
    'django_project',
    'nassav',
    'manage.py',
    'log_config.py',
    'pyproject.toml',
    'uv.lock',
    'README.md',
  ]) {
    const source = path.join(backendDir, name)
    await cp(source, path.join(target, name), {
      recursive: true,
      filter: sourceFilter(source),
    })
  }
  await mkdir(path.join(target, 'config'), { recursive: true })
  await copyFile(
    path.join(backendDir, 'config', 'desktop-config.example.yaml'),
    path.join(target, 'config', 'desktop-config.example.yaml')
  )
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
    if (!relative) {
      return true
    }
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

async function copyTree(source, target) {
  await cp(source, target, {
    recursive: true,
    force: true,
    filter: sourceFilter(source),
  })
}

async function assertExists(filename) {
  try {
    await access(filename)
  } catch {
    throw new Error(`缺少原生 runtime 建置來源：${filename}`)
  }
}

async function hashFile(filename) {
  const content = await readFile(filename)
  return createHash('sha256').update(content).digest('hex')
}

function smokeRuntime() {
  const backendPython = path.join(stageDir, 'backend', 'python', 'python.exe')
  execFileSync(
    backendPython,
    ['-c', 'import django, celery, curl_cffi, psycopg; print(django.VERSION)'],
    {
      env: { ...process.env, PYTHONUTF8: '1' },
      stdio: 'inherit',
    }
  )
  execFileSync(
    path.join(stageDir, 'byparr', 'python', 'python.exe'),
    ['-c', 'import fastapi, invisible_playwright, uvicorn; print("byparr-ok")'],
    { stdio: 'inherit' }
  )
  execFileSync(path.join(stageDir, 'redis', 'redis-server.exe'), ['--version'], {
    stdio: 'inherit',
  })
  execFileSync(path.join(stageDir, 'tools', 'ffmpeg.exe'), ['-version'], {
    stdio: 'ignore',
  })
  execFileSync(path.join(stageDir, 'backend', 'app', 'tools', 'N_m3u8DL-RE.exe'), ['--version'], {
    stdio: 'inherit',
  })
}

function renderNotices(components) {
  return [
    'NASSAV Desktop third-party components',
    '========================================',
    '',
    ...components.flatMap((component) => [
      `${component.name} ${component.version}`,
      `License: ${component.license}`,
      `Source: ${component.source}`,
      `SHA-256: ${component.sha256}`,
      '',
    ]),
    '完整授權文字由各上游發行包提供；重新散布時必須保留其授權與來源。',
    '',
  ].join('\n')
}

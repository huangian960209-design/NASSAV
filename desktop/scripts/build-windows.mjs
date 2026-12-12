import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const scriptDir = path.dirname(fileURLToPath(import.meta.url))
const projectDir = path.resolve(scriptDir, '..')
const cli = path.join(projectDir, 'node_modules', 'electron-builder', 'out', 'cli', 'cli.js')
const shimDir = path.join(scriptDir, 'bin')
const pathKey = Object.keys(process.env).find((key) => key.toLowerCase() === 'path') ?? 'Path'

const args = new Set(process.argv.slice(2))
const isFast = args.has('--fast')
const isDirOnly = args.has('--dir')

if (isFast) {
  const nativeRuntimeDir = path.join(projectDir, 'build', 'native-runtime')
  const iconPath = path.join(projectDir, 'build', 'icon.ico')
  if (!existsSync(nativeRuntimeDir)) {
    console.error(`Missing ${nativeRuntimeDir}. Run "corepack pnpm run stage:native" first.`)
    process.exit(1)
  }
  if (!existsSync(iconPath)) {
    console.error(`Missing ${iconPath}. Run "corepack pnpm run icon" first.`)
    process.exit(1)
  }
}

const builderArgs = isDirOnly
  ? ['--win', '--dir']
  : isFast
    ? ['--win', 'nsis', '-c.compression=store']
    : ['--win', 'nsis']

const child = spawn(process.execPath, [cli, ...builderArgs], {
  cwd: projectDir,
  env: {
    ...process.env,
    [pathKey]: `${shimDir}${path.delimiter}${process.env[pathKey] ?? ''}`,
  },
  stdio: 'inherit',
  windowsHide: true,
})

child.once('error', (error) => {
  console.error(error)
  process.exitCode = 1
})
child.once('close', (exitCode) => {
  process.exitCode = exitCode ?? 1
})

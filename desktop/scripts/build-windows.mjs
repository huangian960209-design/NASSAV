import { spawn } from 'node:child_process'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const scriptDir = path.dirname(fileURLToPath(import.meta.url))
const projectDir = path.resolve(scriptDir, '..')
const cli = path.join(projectDir, 'node_modules', 'electron-builder', 'out', 'cli', 'cli.js')
const shimDir = path.join(scriptDir, 'bin')
const pathKey = Object.keys(process.env).find((key) => key.toLowerCase() === 'path') ?? 'Path'

const child = spawn(process.execPath, [cli, '--win', 'nsis'], {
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

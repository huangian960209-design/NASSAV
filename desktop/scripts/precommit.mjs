import { spawnSync } from 'node:child_process'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

for (const args of [
  ['pnpm', 'install', '--frozen-lockfile'],
  ['pnpm', 'run', 'check'],
]) {
  const result = spawnSync('corepack', args, {
    cwd: path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'),
    shell: process.platform === 'win32',
    stdio: 'inherit',
    windowsHide: true,
  })
  if (result.status !== 0) {
    process.exit(result.status ?? 1)
  }
}

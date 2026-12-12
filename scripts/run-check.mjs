// Fixed check commands, shared by Windows and POSIX pre-commit hooks.
import { spawnSync } from 'node:child_process'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const checks = {
  'backend-compile': [
    'django_backend',
    'uv',
    ['run', 'python', '-m', 'compileall', '-q', 'nassav', 'django_project', 'manage.py'],
  ],
  'frontend-build': ['vue_frontend', 'pnpm', ['run', 'build']],
  'frontend-insights-build': ['vue_frontend', 'corepack', ['pnpm', 'run', 'build:insights']],
  'frontend-tests': ['vue_frontend', 'pnpm', ['run', 'test']],
  'frontend-lint': ['vue_frontend', 'pnpm', ['run', 'lint']],
  'desktop-check': ['desktop', 'corepack', ['pnpm', 'run', 'check']],
  'remote-access-tests': ['remote-access', 'corepack', ['pnpm', 'run', 'test']],
}
const check = checks[process.argv[2]]
if (!check) {
  console.error('Unknown check. Choose: ' + Object.keys(checks).join(', '))
  process.exit(2)
}
const [directory, command, args] = check
// Only fixed pnpm commands use Windows' batch-file launcher; filenames and
// caller-provided command text are never forwarded to a shell.
const result = spawnSync(command, args, {
  cwd: path.join(root, directory),
  stdio: 'inherit',
  shell: process.platform === 'win32' && (command === 'pnpm' || command === 'corepack'),
  env: { ...process.env, PYTHONUTF8: '1' },
})
if (result.error) console.error(result.error.message)
process.exit(result.status ?? 1)

import { createHash } from 'node:crypto'
import {
  cp,
  lstat,
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  realpath,
  rm,
  writeFile,
} from 'node:fs/promises'
import path from 'node:path'
import { spawn } from 'node:child_process'

const assetAllowed = (name) =>
  /^(?:index\.html|sw\.js|reel-pitch-worklet\.js|manifest\.webmanifest|favicon\.(?:ico|svg)|brand-mark\.png|assets\/[\w.-]+\.(?:js|css)|insights-addon\/(?:assets\/)?[\w.-]+\.(?:js|css|html)|pwa\/[\w.-]+\.png|font\/[\w.-]+\.(?:ttf|otf|woff2?))$/.test(
    name
  )

export async function listPublicAssets(source) {
  const root = await realpath(source)
  const files = []
  const excluded = []
  async function walk(relative = '') {
    for (const entry of await readdir(path.join(root, relative), { withFileTypes: true })) {
      const name = relative ? relative + '/' + entry.name : entry.name
      if (entry.isSymbolicLink()) throw new Error('發布目錄含連結，已停止以免上傳私人檔案')
      if (entry.isDirectory()) {
        if (['assets', 'insights-addon', 'insights-addon/assets', 'pwa', 'font'].includes(name))
          await walk(name)
        else excluded.push(name + '/')
      } else if (entry.isFile() && assetAllowed(name)) {
        const file = await lstat(path.join(root, name))
        if (file.size > 64 * 1024 * 1024 || files.length >= 4000)
          throw new Error('發布資源數量或大小異常')
        files.push({ name, bytes: file.size })
      } else excluded.push(name)
    }
  }
  await walk()
  for (const required of [
    'index.html',
    'sw.js',
    'manifest.webmanifest',
    'insights-addon/remote.html',
  ]) {
    if (!files.some((file) => file.name === required))
      throw new Error('缺少必要的前端資源，請先重新構建桌面版')
  }
  return { root, files, excluded }
}

export async function preparePublicBundle(source, destination, secrets = {}) {
  const { root, files, excluded } = await listPublicAssets(source)
  const digest = createHash('sha256')
  await mkdir(destination, { recursive: true })
  const staged = await mkdtemp(path.join(destination, 'public-'))
  try {
    let bytes = 0
    for (const file of files.sort((a, b) => a.name.localeCompare(b.name))) {
      const content = await readFile(path.join(root, file.name))
      if (
        Object.values(secrets).some(
          (value) =>
            typeof value === 'string' && value.length >= 16 && content.includes(Buffer.from(value))
        )
      )
        throw new Error('公開資源中偵測到管理密鑰，已停止發布')
      bytes += content.length
      if (bytes > 512 * 1024 * 1024) throw new Error('公開資源總大小異常')
      digest.update(file.name).update(content)
      await mkdir(path.dirname(path.join(staged, file.name)), { recursive: true })
      await writeFile(path.join(staged, file.name), content)
    }
    const fingerprint = digest.digest('hex')
    return {
      directory: staged,
      fingerprint,
      entries: files.map((file) => file.name),
      files: files.length,
      bytes,
      excluded: excluded.slice(0, 40),
    }
  } catch (error) {
    if (
      path.dirname(path.resolve(staged)) === path.resolve(destination) &&
      path.basename(staged).startsWith('public-')
    )
      await rm(staged, { recursive: true, force: true })
    throw error
  }
}

export async function verifyPublicBundle(plan) {
  const names = []
  async function walk(relative = '') {
    for (const entry of await readdir(path.join(plan.directory, relative), {
      withFileTypes: true,
    })) {
      const name = relative ? relative + '/' + entry.name : entry.name
      if (entry.isSymbolicLink()) throw new Error('發布資源已變更，請重新產生預覽')
      if (entry.isDirectory()) await walk(name)
      else if (entry.isFile() && assetAllowed(name)) names.push(name)
      else throw new Error('發布目錄出現未授權的檔案，請重新產生預覽')
    }
  }
  await walk()
  if (JSON.stringify(names.sort()) !== JSON.stringify([...plan.entries].sort()))
    throw new Error('發布檔案清單已變更')
  const digest = createHash('sha256')
  for (const name of names.sort((a, b) => a.localeCompare(b)))
    digest.update(name).update(await readFile(path.join(plan.directory, name)))
  if (digest.digest('hex') !== plan.fingerprint) throw new Error('發布內容已變更，請重新確認預覽')
}

export function deploymentArguments(action, settings, configuration, directory) {
  switch (action) {
    case 'login':
      return ['login']
    case 'account':
      return ['whoami']
    case 'create-pages':
      return ['pages', 'project', 'create', settings.pagesProject, '--production-branch', 'main']
    case 'worker':
      return ['deploy', '--config', configuration]
    case 'admin-secret':
      return ['secret', 'put', 'ADMIN_TOKEN', '--config', configuration]
    case 'turn-id':
      return ['secret', 'put', 'TURN_KEY_ID', '--config', configuration]
    case 'turn-token':
      return ['secret', 'put', 'TURN_KEY_API_TOKEN', '--config', configuration]
    case 'disable-turn-id':
      return ['secret', 'delete', 'TURN_KEY_ID', '--config', configuration]
    case 'disable-turn-token':
      return ['secret', 'delete', 'TURN_KEY_API_TOKEN', '--config', configuration]
    case 'pages':
      return [
        'pages',
        'deploy',
        directory,
        '--project-name',
        settings.pagesProject,
        '--branch',
        'main',
      ]
    default:
      throw new Error('不支援此部署操作')
  }
}

export async function prepareWorker(moduleRoot, directory, settings) {
  const workerRoot = path.join(directory, 'worker-source')
  for (const folder of ['cloud', 'shared'])
    await cp(path.join(moduleRoot, folder), path.join(workerRoot, folder), {
      recursive: true,
      filter: (source) => !source.includes('.wrangler') && !source.includes('.dev.vars'),
    })
  const configuration = path.join(workerRoot, 'cloud', 'wrangler.json')
  await writeFile(
    configuration,
    JSON.stringify({
      name: settings.workerName,
      main: 'worker.js',
      compatibility_date: '2026-12-01',
      durable_objects: { bindings: [{ name: 'ROOMS', class_name: 'SignalRoom' }] },
      migrations: [{ tag: 'v1', new_sqlite_classes: ['SignalRoom'] }],
      vars: { ALLOWED_ORIGINS: `${settings.appOrigin},http://127.0.0.1:${settings.agentPort}` },
    })
  )
  return configuration
}

export function redactOutput(text, secrets = {}) {
  let clean = text
    .replace(/\u001b\[[0-9;]*m/g, '')
    .replace(/(https?:\/\/[^\s?]+)\?[^\s]+/g, '$1?[hidden]')
  for (const value of Object.values(secrets))
    if (typeof value === 'string' && value) clean = clean.split(value).join('[hidden]')
  return clean.slice(-12000)
}

export function runWrangler(
  node,
  npmCli,
  args,
  { cwd, input, secrets, signal, timeout = 180000 } = {}
) {
  return new Promise((resolve, reject) => {
    const child = spawn(
      node,
      [npmCli, 'exec', '--yes', '--package=wrangler@4', '--', 'wrangler', ...args],
      {
        cwd,
        shell: false,
        windowsHide: true,
        stdio: ['pipe', 'pipe', 'pipe'],
        env: { ...process.env, CI: 'true', WRANGLER_SEND_METRICS: 'false' },
      }
    )
    let output = ''
    const collect = (data) => {
      output = (output + data.toString()).slice(-24000)
    }
    child.stdout.on('data', collect)
    child.stderr.on('data', collect)
    child.stdin.on('error', () => {})
    child.stdin.end(input ? input + '\n' : undefined)
    const abort = () => {
      if (process.platform === 'win32' && Number.isInteger(child.pid) && child.pid > 0)
        spawn('taskkill.exe', ['/PID', String(child.pid), '/T', '/F'], {
          windowsHide: true,
          shell: false,
          stdio: 'ignore',
        })
      else child.kill()
      reject(new Error('部署已取消或逾時，請在 Cloudflare 確認實際狀態'))
    }
    const timer = setTimeout(abort, timeout)
    signal?.addEventListener('abort', abort, { once: true })
    child.on('error', () => {
      clearTimeout(timer)
      signal?.removeEventListener('abort', abort)
      reject(new Error('找不到 Node/npm，請完成環境檢查'))
    })
    child.on('close', (code) => {
      clearTimeout(timer)
      signal?.removeEventListener('abort', abort)
      resolve({ success: code === 0, output: redactOutput(output, secrets) })
    })
    if (signal?.aborted) abort()
  })
}

import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { randomToken } from '../shared/identity.js'

export const defaults = {
  signalingOrigin: '',
  appOrigin: '',
  workerName: 'nyxia-remote-signal',
  pagesProject: 'nyxia-library',
  agentPort: 9785,
  autoStart: false,
  keepInTray: false,
  restartOnFailure: false,
  turnEnabled: false,
}

export function validOrigin(value, allowEmpty = true) {
  if (value === '' && allowEmpty) return ''
  const url = new URL(value)
  const local =
    url.protocol === 'http:' && ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname)
  if (
    (!local && url.protocol !== 'https:') ||
    url.username ||
    url.password ||
    url.pathname !== '/' ||
    url.search ||
    url.hash
  )
    throw new Error('請填寫完整的 HTTPS 網站來源，不含子路徑或參數；僅本機開發可使用 loopback HTTP')
  return url.origin
}

export function validateSettings(input) {
  const result = { ...defaults }
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error('設定格式不正確')
  for (const field of ['signalingOrigin', 'appOrigin']) {
    if (typeof input[field] !== 'string') throw new Error('網站設定格式不正確')
    result[field] = validOrigin(input[field].trim())
  }
  for (const field of ['workerName', 'pagesProject']) {
    if (typeof input[field] !== 'string' || !/^[a-z][a-z0-9-]{2,49}$/.test(input[field]))
      throw new Error('專案名稱需為 3 至 50 個小寫字母、數字或連字號')
    result[field] = input[field]
  }
  for (const field of ['autoStart', 'keepInTray', 'restartOnFailure', 'turnEnabled']) {
    if (typeof input[field] !== 'boolean') throw new Error('開關設定格式不正確')
    result[field] = input[field]
  }
  if (!Number.isInteger(input.agentPort) || input.agentPort < 1024 || input.agentPort > 65535)
    throw new Error('Agent 連接埠需介於 1024 與 65535')
  result.agentPort = input.agentPort
  return result
}

export class RemoteSettings {
  constructor(directory, cipher, env = process.env) {
    this.directory = directory
    this.cipher = cipher
    this.env = env
    this.public = { ...defaults }
    this.secrets = {}
  }

  async load() {
    try {
      const text = await readFile(path.join(this.directory, 'desktop-remote.json'), 'utf8')
      if (text.length > 65536) throw new Error('設定檔過大')
      const stored = JSON.parse(text)
      if (stored.version !== 1) throw new Error('設定版本不支援')
      this.public = validateSettings(stored.settings)
      if (stored.vault) {
        if (!this.cipher.available()) throw new Error('作業系統的安全儲存服務不可用')
        this.secrets = JSON.parse(this.cipher.decrypt(Buffer.from(stored.vault, 'base64')))
        if (
          !this.secrets ||
          typeof this.secrets !== 'object' ||
          Array.isArray(this.secrets) ||
          ['adminToken', 'turnKeyId', 'turnKeyToken'].some(
            (field) => this.secrets[field] !== undefined && typeof this.secrets[field] !== 'string'
          )
        )
          throw new Error('Invalid encrypted settings')
      }
    } catch (error) {
      if (error.code !== 'ENOENT')
        throw new Error('無法讀取遠端設定，請檢查檔案權限或使用原 Windows 帳號開啟')
      this.public.signalingOrigin =
        this.env.NYXIA_SIGNALING_ORIGIN || this.env.NASSAV_SIGNALING_ORIGIN || ''
      this.public.appOrigin =
        this.env.NYXIA_REMOTE_APP_ORIGIN || this.env.NASSAV_REMOTE_APP_ORIGIN || ''
      this.secrets.adminToken =
        this.env.NYXIA_SIGNALING_ADMIN_TOKEN || this.env.NASSAV_SIGNALING_ADMIN_TOKEN || ''
      if (this.env.NYXIA_REMOTE_PORT || this.env.NASSAV_REMOTE_PORT)
        this.public.agentPort = Number(this.env.NYXIA_REMOTE_PORT || this.env.NASSAV_REMOTE_PORT)
      this.public = validateSettings(this.public)
    }
    return this.read()
  }

  read() {
    return {
      ...this.public,
      hasAdminToken: Boolean(this.secrets.adminToken),
      hasTurnKey: Boolean(this.secrets.turnKeyId && this.secrets.turnKeyToken),
      secureStorage: this.cipher.available(),
    }
  }

  async save(input, secretInput = {}) {
    const settings = validateSettings(input)
    const secrets = { ...this.secrets }
    for (const field of ['adminToken', 'turnKeyId', 'turnKeyToken']) {
      if (secretInput[field] === undefined || secretInput[field] === '') continue
      if (
        typeof secretInput[field] !== 'string' ||
        secretInput[field].length > 4096 ||
        /[\r\n]/.test(secretInput[field])
      )
        throw new Error('密鑰格式不正確')
      secrets[field] = secretInput[field]
    }
    if (settings.turnEnabled && !(secrets.turnKeyId && secrets.turnKeyToken))
      throw new Error('啟用 TURN 前請先填入 TURN Key ID 與 API Token')
    if (!this.cipher.available()) throw new Error('安全儲存不可用，未將密鑰寫入磁碟')
    await mkdir(this.directory, { recursive: true, mode: 0o700 })
    const target = path.join(this.directory, 'desktop-remote.json')
    const content = JSON.stringify({
      version: 1,
      settings,
      vault: this.cipher.encrypt(JSON.stringify(secrets)).toString('base64'),
    })
    await writeFile(target + '.tmp', content, { mode: 0o600 })
    await rename(target + '.tmp', target)
    this.public = settings
    this.secrets = secrets
    return this.read()
  }

  async generate() {
    return this.save(this.public, { adminToken: randomToken() })
  }
}

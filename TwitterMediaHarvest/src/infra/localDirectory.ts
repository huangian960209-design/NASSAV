import { openDB } from 'idb'

export type WritableDirectory = FileSystemDirectoryHandle & {
  queryPermission(options: { mode: 'readwrite' }): Promise<PermissionState>
  requestPermission(options: { mode: 'readwrite' }): Promise<PermissionState>
}

const database = () =>
  openDB('nassav-directory', 1, {
    upgrade(db) {
      db.createObjectStore('settings')
      db.createObjectStore('jobs', { keyPath: 'id' })
    },
  })

export type DirectoryJob = {
  document?: string
  destination?: 'thumbnail' | 'photo'
  id: number
  filename: string
  url: string
  fileSize: number
  state: 'queued' | 'running' | 'complete' | 'failed'
  error?: string
  tracked?: boolean
}

export async function getDirectory(
  destination?: 'thumbnail' | 'photo'
): Promise<WritableDirectory | undefined> {
  const db = await database()
  try {
    if (destination === 'photo') {
      const photo = await db.get('settings', 'photoDirectory')
      if (photo) return photo
    }
    if (destination === 'thumbnail') {
      const thumbnail = await db.get('settings', 'thumbnailDirectory')
      if (thumbnail) return thumbnail
    }
    return await db.get('settings', 'directory')
  } finally {
    db.close()
  }
}

export async function setDirectory(
  handle: WritableDirectory | undefined,
  destination?: 'thumbnail' | 'photo'
): Promise<void> {
  const db = await database()
  const key =
    destination === 'photo'
      ? 'photoDirectory'
      : destination === 'thumbnail'
        ? 'thumbnailDirectory'
        : 'directory'
  try {
    if (handle) await db.put('settings', handle, key)
    else await db.delete('settings', key)
  } finally {
    db.close()
  }
}

export async function chooseDirectory(
  destination?: 'thumbnail' | 'photo'
): Promise<WritableDirectory> {
  const picker = (
    window as unknown as {
      showDirectoryPicker?: (options: {
        mode: string
        id: string
      }) => Promise<WritableDirectory>
    }
  ).showDirectoryPicker
  if (!picker)
    throw new Error('此瀏覽器不支援資料夾寫入，請使用桌面版 Chrome 或 Edge。')
  const handle = await picker.call(window, {
    mode: 'readwrite',
    id: destination === 'thumbnail' ? 'nassav-thumbnails' : 'nassav-downloads',
  })
  await setDirectory(handle, destination)
  return handle
}

export async function saveJob(job: DirectoryJob): Promise<void> {
  const db = await database()
  try {
    await db.put('jobs', job)
  } finally {
    db.close()
  }
}

export async function getJob(id: number): Promise<DirectoryJob | undefined> {
  const db = await database()
  try {
    return await db.get('jobs', id)
  } finally {
    db.close()
  }
}

export function safeSegments(filename: string): string[] {
  const segments = filename.replace(/\\/g, '/').split('/')
  if (
    segments.some(
      part =>
        !part ||
        part === '.' ||
        part === '..' ||
        /[<>:"|?*]/.test(part) ||
        [...part].some(char => char.charCodeAt(0) < 32)
    )
  ) {
    throw new Error('下載檔名包含不允許的路徑字元。')
  }
  return segments
}

export function newDirectoryJobId(): number {
  const values = crypto.getRandomValues(new Uint32Array(2))
  return -(values[0] * 1048576 + (values[1] & 1048575) + 1)
}

export function validateMediaUrl(value: string): void {
  const url = new URL(value)
  if (
    url.protocol !== 'https:' ||
    !['pbs.twimg.com', 'video.twimg.com'].includes(url.hostname)
  ) {
    throw new Error('不允許的媒體下載網址。')
  }
}

export async function writeMedia(
  directory: WritableDirectory,
  job: DirectoryJob,
  signal: AbortSignal,
  progress: (size: number) => void
): Promise<number> {
  validateMediaUrl(job.url)
  const segments = safeSegments(job.filename)
  let parent: FileSystemDirectoryHandle = directory
  for (const name of segments.slice(0, -1))
    parent = await parent.getDirectoryHandle(name, { create: true })
  const response = await fetch(job.url, {
    signal,
    credentials: 'omit',
    redirect: 'error',
  })
  if (!response.ok || !response.body)
    throw new Error(`媒體下載失敗（HTTP ${response.status}）。`)
  const file = await parent.getFileHandle(segments[segments.length - 1], {
    create: true,
  })
  const writable = await file.createWritable()
  let size = 0
  try {
    await response.body
      .pipeThrough(
        new TransformStream<Uint8Array, Uint8Array>({
          transform(chunk, controller) {
            size += chunk.byteLength
            progress(size)
            controller.enqueue(chunk)
          },
        })
      )
      .pipeTo(writable, { signal })
    return size
  } catch (error) {
    try {
      await writable.abort()
    } catch {
      /* pipeTo may already have aborted */
    }
    throw error
  }
}

export async function writeDocument(
  directory: WritableDirectory,
  filename: string,
  content: string
): Promise<number> {
  const segments = safeSegments(filename)
  let parent: FileSystemDirectoryHandle = directory
  for (const name of segments.slice(0, -1))
    parent = await parent.getDirectoryHandle(name, { create: true })
  const file = await parent.getFileHandle(segments[segments.length - 1], {
    create: true,
  })
  const writable = await file.createWritable()
  try {
    await writable.write(content)
    await writable.close()
    return new TextEncoder().encode(content).byteLength
  } catch (error) {
    try {
      await writable.abort()
    } catch {
      /* already closed */
    }
    throw error
  }
}

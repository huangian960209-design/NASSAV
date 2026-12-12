// Deploy only the X detail delete method; preserve other packaged backend patches.
import { readFile, writeFile, access } from 'node:fs/promises'
import path from 'node:path'
const root = process.cwd()
const source = await readFile(path.join(root, 'django_backend/nassav/xvideo/views.py'), 'utf8').then(text => text.replaceAll('\r\n', '\n'))
function bounds(code) {
  const start = code.indexOf('    def delete(self, request, video_id: int):', code.indexOf('class XVideoDetailView'))
  const end = code.indexOf('\n\n\nclass XVideoCoverView', start)
  if (start < 0 || end < start) throw new Error('Cannot identify unique X delete method')
  return [start, end]
}
const [a,b] = bounds(source)
const targets = [
  path.join(root, 'desktop/build/native-runtime/backend/app/nassav/xvideo/views.py'),
  'C:/Users/huang/AppData/Local/NASSAV/runtime/0.2.0/backend/app/nassav/xvideo/views.py',
]
for (const filename of targets) {
  const before = await readFile(filename, 'utf8').then(text => text.replaceAll('\r\n', '\n'))
  const [start,end] = bounds(before)
  if (!before.includes('from .paths import') || !before.includes('xvideo_root')) throw new Error('Unknown backend')
  const after = before.slice(0,start) + source.slice(a,b) + before.slice(end)
  if (process.argv.includes('--apply')) {
    try { await access(filename+'.x-delete-base') } catch { await writeFile(filename+'.x-delete-base',before) }
    await writeFile(filename,after)
  }
  console.log(`${process.argv.includes('--apply') ? 'Updated' : 'Validated'} X delete: ${filename}`)
}

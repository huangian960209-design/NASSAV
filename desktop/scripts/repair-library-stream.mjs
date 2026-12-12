import { readFile, writeFile, copyFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const source = path.join(root, 'django_backend/nassav')
const targets = [
  path.join(root, 'desktop/build/native-runtime/backend/app/nassav'),
  path.join(root, 'desktop/release/win-unpacked/resources/runtime/backend/app/nassav'),
  path.join(
    root,
    'desktop/release-caption-fixed/win-unpacked/resources/runtime/backend/app/nassav'
  ),
  'C:/Users/huang/AppData/Local/NASSAV/runtime/0.2.0/backend/app/nassav',
]
for (const target of targets) {
  await copyFile(path.join(source, 'download_stream.py'), path.join(target, 'download_stream.py'))
  await copyFile(path.join(source, 'video_lookahead.py'), path.join(target, 'video_lookahead.py'))
  await copyFile(path.join(source, 'video_faststart.py'), path.join(target, 'video_faststart.py'))
  const taskPath = path.join(target, 'tasks.py')
  let taskText = (await readFile(taskPath, 'utf8')).replaceAll('\r\n', '\n')
  if (!taskText.includes('ensure_faststart(Path(settings.VIDEO_DIR)')) {
    const anchor = '        if success:\n            # 从 Redis 队列中移除任务'
    if (!taskText.includes(anchor))
      throw new Error(`Download completion anchor missing: ${taskPath}`)
    taskText = taskText.replace(
      anchor,
      `        if success:
            from pathlib import Path

            from .video_faststart import ensure_faststart

            ensure_faststart(Path(settings.VIDEO_DIR) / f"{avid}.mp4")
            # 从 Redis 队列中移除任务`
    )
    await writeFile(taskPath, taskText)
  }
  const xview = path.join(target, 'xvideo/views.py')
  let content = await readFile(xview, 'utf8')
  const sourceView = await readFile(path.join(source, 'xvideo/views.py'), 'utf8')
  const iterator = sourceView.slice(
    sourceView.indexOf('    async def _iter_file('),
    sourceView.indexOf(
      '    def get(self, request, video_id: int):',
      sourceView.indexOf('class XVideoStreamView')
    )
  )
  const iteratorPattern =
    / {4}(?:async )?def _iter_file\([\s\S]*?(?= {4}def get\(self, request, video_id: int\):)/
  if (!iteratorPattern.test(content)) throw new Error(`X stream iterator missing: ${xview}`)
  content = content.replace(iteratorPattern, iterator)
  content = content.replace('    chunk_size = 1024 * 1024', '    chunk_size = 256 * 1024')
  if (!content.includes('import asyncio'))
    content = content.replace('import mimetypes', 'import asyncio\nimport mimetypes')
  if (!content.includes('def stream_file(')) {
    content = content.replace(
      '        file_size = path.stat().st_size',
      '        return self.stream_file(request, path)\n\n    def stream_file(self, request, path: Path):\n        file_size = path.stat().st_size'
    )
  }
  await writeFile(xview, content)
  const urls = path.join(target, 'urls.py')
  let routing = await readFile(urls, 'utf8')
  if (!routing.includes('downloads-stream')) {
    routing = routing.replace(
      'from . import auth_views, views',
      'from . import auth_views, views\nfrom .download_stream import DownloadLookaheadView, DownloadStreamView'
    )
    routing = routing.replace(
      'urlpatterns = [',
      `urlpatterns = [
    path("api/downloads/<str:avid>/stream", DownloadStreamView.as_view(), name="downloads-stream"),
    path("api/downloads/<str:avid>/lookahead", DownloadLookaheadView.as_view(), name="downloads-lookahead"),`
    )
    await writeFile(urls, routing)
  }
  console.log(`Library streaming repaired: ${target}`)
}

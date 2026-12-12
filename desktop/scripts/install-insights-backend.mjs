// Usage: node desktop/scripts/install-insights-backend.mjs [--apply] [--target ABSOLUTE_BACKEND_APP]
// Add only analytics modules and reversible registration blocks; preserve other backend fixes.
import { cp, mkdir, readFile, writeFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const source = path.join(root, 'django_backend')
const index = process.argv.indexOf('--target')
if (index >= 0 && (!process.argv[index + 1] || !path.isAbsolute(process.argv[index + 1])))
  throw new Error('--target requires an absolute backend app directory')
const targets =
  index >= 0
    ? [path.resolve(process.argv[index + 1])]
    : [
        path.join(root, 'desktop/build/native-runtime/backend/app'),
        path.join(root, 'desktop/release/win-unpacked/resources/runtime/backend/app'),
      ]
const files = [
  'analytics_models.py',
  'analytics_rules.py',
  'analytics_service.py',
  'analytics_views.py',
  'analytics_tasks.py',
].map((name) => `nassav/${name}`)
files.push(
  'nassav/subtitle_models.py',
  'nassav/subtitle_model_views.py',
  'nassav/subtitle_views.py',
  'nassav/subtitle_tasks.py',
  'nassav/subtitles',
  'nassav/migrations/0037_subtitle_job.py',
  'nassav/migrations/0038_subtitle_translation.py',
  'nassav/migrations/0039_subtitle_advanced.py',
  'nassav/migrations/0040_subtitle_quality_report.py',
  'nassav/migrations/0041_subtitle_segmentation.py',
  'nassav/migrations/0042_subtitle_languages.py',
  'nassav/management/commands/subtitle_library.py',
  'nassav/photo_models.py',
  'nassav/photo_library.py',
  'nassav/photo_views.py',
  'nassav/migrations/0036_photo_library.py',
  'nassav/migrations/0035_video_insights.py',
  'nassav/management/commands/prune_analytics.py'
)
const registrations = {
  'nassav/models.py':
    'from nassav.analytics_models import (AchievementRecord, AnalyticsEvent, AnalyticsSettings, PeriodicRecap, VideoDailyStat, WatchSession)\n',
  'nassav/tasks.py':
    'from nassav.analytics_tasks import maintain_analytics_task as maintain_analytics_task\n',
  'nassav/urls.py':
    'from nassav.analytics_views import (AnalyticsSettingsView, AnalyticsEventsView, AnalyticsOverviewView, AnalyticsRecapView, AnalyticsDataView, AnalyticsHighlightsView)\nurlpatterns += [\n    path("api/insights/settings", AnalyticsSettingsView.as_view(), name="insights-settings"),\n    path("api/insights/events", AnalyticsEventsView.as_view(), name="insights-events"),\n    path("api/insights/overview", AnalyticsOverviewView.as_view(), name="insights-overview"),\n    path("api/insights/recap/<int:year>", AnalyticsRecapView.as_view(), name="insights-recap"),\n    path("api/insights/data", AnalyticsDataView.as_view(), name="insights-data"),\n    path("api/insights/highlights", AnalyticsHighlightsView.as_view(), name="insights-highlights"),\n]\n',
  'django_project/settings.py':
    'from celery.schedules import crontab as _insights_crontab\nCELERY_BEAT_SCHEDULE["maintain-video-insights"] = {"task": "nassav.tasks.maintain_analytics_task", "schedule": _insights_crontab(hour=3, minute=45)}\n',
}
for (const target of targets) {
  const modifications = []
  for (const [name, block] of Object.entries(registrations)) {
    const filename = path.join(target, name)
    const before = await readFile(filename, 'utf8')
    if (before.includes('# NASSAV INSIGHTS ADDON')) continue
    if (name === 'nassav/models.py' && before.includes('from .analytics_models import')) continue
    if (name === 'nassav/urls.py' && before.includes('insights-settings')) continue
    if (name === 'nassav/tasks.py' && before.includes('def maintain_analytics_task')) continue
    if (name === 'django_project/settings.py' && before.includes('maintain-video-insights'))
      continue
    modifications.push({
      filename,
      before,
      after: before.trimEnd() + '\n\n# NASSAV INSIGHTS ADDON\n' + block,
    })
  }
  const photoRegistrations = {
    'nassav/models.py':
      'from nassav.photo_models import Photo as Photo, PhotoSourceFile as PhotoSourceFile\n',
    'nassav/urls.py':
      'from nassav.photo_views import PhotosView, PhotoDetailView, PhotoImageView, PhotoScanView, PhotoViewedView\nurlpatterns += [\n    path("api/photos", PhotosView.as_view(), name="photos"),\n    path("api/photos/scan", PhotoScanView.as_view(), name="photo-scan"),\n    path("api/photos/<uuid:photo_id>", PhotoDetailView.as_view(), name="photo-detail"),\n    path("api/photos/<uuid:photo_id>/viewed", PhotoViewedView.as_view(), name="photo-viewed"),\n    path("api/photos/<uuid:photo_id>/image", PhotoImageView.as_view(), name="photo-image"),\n    path("api/photos/<uuid:photo_id>/thumbnail", PhotoImageView.as_view(), {"thumbnail": True}, name="photo-thumbnail"),\n]\n',
  }
  for (const [name, block] of Object.entries(photoRegistrations)) {
    const filename = path.join(target, name)
    const pending = modifications.find((item) => item.filename === filename)
    const before = pending ? pending.after : await readFile(filename, 'utf8')
    if (before.includes('from nassav.photo_') || before.includes('from .photo_')) continue
    const after = before.trimEnd() + '\n\n# NASSAV PHOTO LIBRARY\n' + block
    if (pending) pending.after = after
    else modifications.push({ filename, before, after })
  }
  const subtitleRegistrations = {
    'nassav/models.py': 'from nassav.subtitle_models import SubtitleJob as SubtitleJob\n',
    'nassav/tasks.py':
      'from nassav.subtitle_tasks import generate_subtitles_task as generate_subtitles_task\n',
    'nassav/urls.py':
      'from nassav.subtitle_views import SubtitlesView, SubtitleTrackView\nurlpatterns += [\n    path("api/subtitles/<str:target>", SubtitlesView.as_view(), name="subtitles"),\n    path("api/subtitles/<str:target>/<str:language>.vtt", SubtitleTrackView.as_view(), name="subtitle-track"),\n]\n',
  }
  for (const [name, block] of Object.entries(subtitleRegistrations)) {
    const filename = path.join(target, name)
    const pending = modifications.find((item) => item.filename === filename)
    const before = pending ? pending.after : await readFile(filename, 'utf8')
    if (before.includes('from nassav.subtitle_') || before.includes('from .subtitle_')) continue
    const after = before.trimEnd() + '\n\n# NASSAV SUBTITLES\n' + block
    if (pending) pending.after = after
    else modifications.push({ filename, before, after })
  }
  {
    const filename = path.join(target, 'nassav/urls.py')
    const pending = modifications.find((item) => item.filename === filename)
    const before = pending ? pending.after : await readFile(filename, 'utf8')
    if (!before.includes('name="subtitle-models"') && !before.includes("name='subtitle-models'")) {
      const after =
        before +
        '\nfrom nassav.subtitle_model_views import SubtitleModelsView\nurlpatterns += [path("api/subtitle-models", SubtitleModelsView.as_view(), name="subtitle-models")]\n'
      if (pending) pending.after = after
      else modifications.push({ filename, before, after })
    }
  }
  {
    const filename = path.join(target, 'nassav/urls.py')
    const pending = modifications.find((item) => item.filename === filename)
    const before = pending ? pending.after : await readFile(filename, 'utf8')
    if (
      !before.includes('name="subtitle-entities"') &&
      !before.includes("name='subtitle-entities'")
    ) {
      const after =
        before +
        '\nfrom nassav.subtitle_views import SubtitleEntitiesView\nurlpatterns += [path("api/subtitles/<str:target>/entities", SubtitleEntitiesView.as_view(), name="subtitle-entities")]\n'
      if (pending) pending.after = after
      else modifications.push({ filename, before, after })
    }
  }
  if (process.argv.includes('--apply')) {
    for (const name of files) {
      await mkdir(path.dirname(path.join(target, name)), { recursive: true })
      await cp(path.join(source, name), path.join(target, name), {
        recursive: true,
        filter: (item) => !item.includes('__pycache__') && !item.endsWith('.pyc'),
      })
    }
    for (const { filename, before, after } of modifications) {
      await writeFile(filename + '.insights-base', before)
      await writeFile(filename, after)
    }
  }
  console.log(
    `${process.argv.includes('--apply') ? 'Installed' : 'Validated'} analytics backend: ${target}; ${files.length} modules, ${modifications.length} registration blocks`
  )
}

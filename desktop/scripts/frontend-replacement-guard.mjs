import { readdir, readFile } from 'node:fs/promises'
import path from 'node:path'

async function isPreservedSidebarHost(dist) {
  try {
    const html = await readFile(path.join(dist, 'index.html'), 'utf8')
    const entry = html.match(/src="\/assets\/([^"?]+\.js)/)?.[1]
    if (!entry || !entry.startsWith('index') || !/^[\w.$-]+\.js$/.test(entry)) return false
    return (await readFile(path.join(dist, 'assets', entry), 'utf8')).includes(
      'sidebar-drag desktop-window-drag'
    )
  } catch (error) {
    if (error.code === 'ENOENT') return false
    throw error
  }
}

async function hasInstalledAddons(dist) {
  try {
    const html = await readFile(path.join(dist, 'index.html'), 'utf8')
    if (
      !html.includes('/insights-addon/assets/home-') ||
      !html.includes('/insights-addon/assets/photos-')
    ) {
      return false
    }
    const addonFiles = await readdir(path.join(dist, 'insights-addon'))
    const hasHost = addonFiles.some((f) => /^host-[\w-]+\.js$/.test(f))
    const hasHome = addonFiles.some((f) => /^home-[\w-]+\.js$/.test(f))
    const hasPhotos = addonFiles.some((f) => /^photos-[\w-]+\.js$/.test(f))
    return hasHost && hasHome && hasPhotos
  } catch (error) {
    if (error.code === 'ENOENT') return false
    throw error
  }
}

export async function assertCurrentFrontend(dist) {
  if (!(await isPreservedSidebarHost(dist)))
    throw new Error(
      `Current sidebar frontend is missing or invalid: ${dist}. Refusing to fall back to the legacy source frontend.`
    )
}

export async function assertCompleteFrontend(dist) {
  await assertCurrentFrontend(dist)
  if (!(await hasInstalledAddons(dist))) {
    throw new Error(
      `Preserved frontend add-ons (Home Feed / Photo Library / Insights) are missing in: ${dist}. Run corepack pnpm run build in vue_frontend/ first.`
    )
  }
}

export async function assertFrontendReplacement(source, targets, explicitReplacement = false) {
  if (explicitReplacement || (await isPreservedSidebarHost(source))) return
  for (const target of targets) {
    if (await isPreservedSidebarHost(target))
      throw new Error(
        `Refusing to replace the newer sidebar frontend with the older source build: ${target}. Use build:insights and install-insights-addon.mjs for insights updates.`
      )
  }
}

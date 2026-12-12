import { readFile } from 'node:fs/promises'
import path from 'node:path'

async function hasSidebar(dist) {
  try {
    const html = await readFile(path.join(dist, 'index.html'), 'utf8')
    const entry = html.match(/src="\/assets\/([^"?]+\.js)/)?.[1]
    if (!entry || !/^[\w.$-]+\.js$/.test(entry)) return false
    return (await readFile(path.join(dist, 'assets', entry), 'utf8')).includes(
      'sidebar-drag desktop-window-drag'
    )
  } catch (error) {
    if (error.code === 'ENOENT') return false
    throw error
  }
}

export async function assertCurrentFrontend(dist) {
  if (!(await hasSidebar(dist)))
    throw new Error(
      `Current sidebar frontend is missing or invalid: ${dist}. Refusing to fall back to the legacy source frontend.`
    )
}

export async function assertFrontendReplacement(source, targets, explicitReplacement = false) {
  if (explicitReplacement || (await hasSidebar(source))) return
  for (const target of targets) {
    if (await hasSidebar(target))
      throw new Error(
        `Refusing to replace the newer sidebar frontend with the older source build: ${target}. Use build:insights and install-insights-addon.mjs for insights updates. --replace-from-source explicitly permits replacing the entire UI.`
      )
  }
}

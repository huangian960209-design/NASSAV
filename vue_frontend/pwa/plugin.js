import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'

// Precache only build-owned code and the public app shell, never public/media trees.
export function pwaPlugin() {
  return {
    name: 'nassav-pwa',
    apply: 'build',
    enforce: 'post',
    generateBundle(_, bundle) {
      const files = Object.keys(bundle).filter(
        (name) =>
          name === 'index.html' ||
          /^(?:assets\/[^/]+\.(?:js|css)|insights-addon\/(?:assets\/)?[^/]+\.(?:js|css|html))$/.test(
            name
          )
      )
      const shell = [
        '/index.html',
        '/manifest.webmanifest',
        '/pwa/icon-192.png',
        '/pwa/icon-512.png',
        '/pwa/maskable-512.png',
        '/pwa/apple-touch-icon.png',
      ]
      const remote = readFileSync(new URL('./remote-worker.js', import.meta.url), 'utf8').replace(
        /^export /gm,
        ''
      )
      const template = readFileSync(new URL('./worker.js', import.meta.url), 'utf8').replace(
        '__REMOTE_FETCH__',
        remote
      )
      const hash = createHash('sha256').update(template)
      for (const name of files) hash.update(name).update(bundle[name].code ?? bundle[name].source)
      for (const name of shell.filter((name) => name !== '/index.html')) {
        hash.update(readFileSync(new URL(`../public${name}`, import.meta.url)))
      }
      const version = hash.digest('hex').slice(0, 16)
      const source = template
        .replace(
          '__PRECACHE__',
          JSON.stringify([...new Set([...shell, ...files.map((name) => `/${name}`)])])
        )
        .replace('__VERSION__', JSON.stringify(version))
      this.emitFile({ type: 'asset', fileName: 'sw.js', source })
    },
  }
}

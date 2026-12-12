import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createRequire } from 'node:module'
import { readFileSync, readdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import path from 'node:path'
import { buildXVideoDetail } from '../../desktop/scripts/x-video-detail-adapter.mjs'

const packages = fileURLToPath(new URL('../node_modules/.pnpm/', import.meta.url))
const require = createRequire(import.meta.url)
function dependency(prefix, name) {
  const folder = readdirSync(packages).find((item) => item.startsWith(prefix))
  return require(path.join(packages, folder, 'node_modules', name))
}
const compiler = dependency('@vue+compiler-sfc@', '@vue/compiler-sfc')
const { parse } = dependency('@babel+parser@', '@babel/parser')
const source = readFileSync(new URL('../src/views/XVideoDetailView.vue', import.meta.url), 'utf8')
const original = `import {} from './index-host.js';
import {} from './AddToCollectionMenu-host.js';
import {} from './LoadingSpinner-host.js';
const page={__name:"XVideoDetailView"};export default page;`
const entryCode = `const host=()=>{};export {${['c', 'q', 'z', 'l', 'L', 'aU', 'G', 'I', 'e', 'o', 'g', 'i', 'h', 't', 'n', 'x', 'd', 'U', 'H', 's'].map((name) => `host as ${name}`).join(',')}};`
const options = { compiler, parse, original, entryCode }

test('X detail SFC compiles against shared host modules without a second Vue or insights tracker', () => {
  const result = buildXVideoDetail(source, options)
  const ast = parse(result, { sourceType: 'module' })
  const imports = ast.program.body.filter((node) => node.type === 'ImportDeclaration')
  assert.deepEqual([...new Set(imports.map((node) => node.source.value))].sort(), [
    './AddToCollectionMenu-host.js',
    './LoadingSpinner-host.js',
    './index-host.js',
  ])
  assert.doesNotMatch(result, /usePlaybackInsights|trackInsightsVideo|createApp/)
  assert.match(result, /increment_watch_count/)
  assert.match(result, /client_updated_at/)
  assert.match(result, /confirmDelete/)
})

test('X detail rejects missing host dependencies, runtime exports and unbridged imports', () => {
  assert.throws(
    () => buildXVideoDetail(source, { ...options, original: 'export default {}' }),
    /Cannot identify/
  )
  assert.throws(
    () => buildXVideoDetail(source, { ...options, entryCode: 'export {}' }),
    /runtime exports changed/
  )
  assert.throws(
    () =>
      buildXVideoDetail(
        source.replace('import { computed,', 'import { onMounted, computed,'),
        options
      ),
    /Unsupported X detail import/
  )
})

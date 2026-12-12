// Sync the library duration field and prioritize the current player's startup.
import { readFile, readdir, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const packages = path.join(root, 'vue_frontend/node_modules/.pnpm')
const parserPackage = (await readdir(packages)).find((name) => name.startsWith('@babel+parser@'))
const { parse } = createRequire(import.meta.url)(
  path.join(packages, parserPackage, 'node_modules/@babel/parser')
)
const marker = '-priority20261127'
const targets = [
  path.join(root, 'desktop/build/native-runtime'),
  path.join(root, 'desktop/release/win-unpacked/resources/runtime'),
  path.join(root, 'desktop/release-caption-fixed/win-unpacked/resources/runtime'),
  'C:/Users/huang/AppData/Local/NASSAV/runtime/0.2.0',
]

function patch(code) {
  if (!code.includes('目前沒有已下載的影片')) return code
  const functions = []
  const visit = (node) => {
    if (!node || typeof node !== 'object') return
    if (node.type === 'FunctionDeclaration') functions.push(node)
    for (const value of Object.values(node)) {
      if (Array.isArray(value)) value.forEach(visit)
      else if (value && typeof value === 'object') visit(value)
    }
  }
  visit(parse(code, { sourceType: 'module' }).program)
  const candidates = functions.filter((node) => {
    const text = code.slice(node.start, node.end)
    return (
      node.async &&
      !node.params.length &&
      node.end - node.start < 4000 &&
      text.includes('.play()') &&
      text.includes('.currentTime') &&
      text.includes('.readyState>=')
    )
  })
  if (candidates.length !== 1)
    throw new Error(`Current-player function not unique: ${candidates.map((node) => node.id.name)}`)
  const current = candidates[0]
  const prefetch = current.body.body.find((node) => {
    if (node.type !== 'ExpressionStatement') return false
    const call =
      node.expression.type === 'UnaryExpression' ? node.expression.argument : node.expression
    return (
      call.type === 'CallExpression' &&
      call.callee.type === 'Identifier' &&
      call.arguments.length === 1 &&
      functions.some(
        (fn) =>
          fn.id.name === call.callee.name &&
          fn.async &&
          code.slice(fn.start, fn.end).includes('Promise.all')
      )
    )
  })
  const guarded = current.body.body.find((node) => node.type === 'TryStatement')
  if (!prefetch || !guarded) throw new Error('Startup prefetch/try anchors missing')
  const call = code.slice(prefetch.start, prefetch.end)
  code = code.slice(0, guarded.block.end - 1) + ';' + call + code.slice(guarded.block.end - 1)
  code = code.slice(0, prefetch.start) + code.slice(prefetch.end)
  parse(code, { sourceType: 'module' })
  return code
}

for (const target of targets) {
  const serializer = path.join(target, 'backend/app/nassav/serializers.py')
  let backend = await readFile(serializer, 'utf8')
  const start = backend.indexOf('class ResourceSummarySerializer(')
  const end = backend.indexOf('\nclass ', start + 1)
  if (start < 0) throw new Error(`Summary serializer missing: ${target}`)
  const summary = backend.slice(start, end < 0 ? undefined : end)
  if (!/\n {4}duration =/.test(summary)) {
    const anchor = '    avid = serializers.CharField()'
    if (!summary.includes(anchor)) throw new Error('Summary avid anchor missing')
    backend =
      backend.slice(0, start) +
      summary.replace(
        anchor,
        `${anchor}\n    duration = serializers.IntegerField(allow_null=True, required=False)`
      ) +
      (end < 0 ? '' : backend.slice(end))
    await writeFile(serializer, backend)
  }
  const dist = path.join(target, 'frontend/dist')
  const assets = path.join(dist, 'assets')
  const indexPath = path.join(dist, 'index.html')
  let html = await readFile(indexPath, 'utf8')
  if (html.includes(marker)) {
    console.log(`Already optimized: ${target}`)
    continue
  }
  const entry = html.match(/\/assets\/([^"']+\.js)/)?.[1]
  if (!entry) throw new Error('Entry missing')
  const graph = new Map()
  const pending = [entry]
  while (pending.length) {
    const name = pending.pop()
    if (graph.has(name)) continue
    const text = await readFile(path.join(assets, name), 'utf8')
    graph.set(name, text)
    for (const match of text.matchAll(/(?:assets\/|\.\/)([\w.-]+\.js)/g)) {
      if (!graph.has(match[1])) pending.push(match[1])
    }
  }
  const mapping = new Map(
    [...graph.keys()].map((name) => [name, name.replace(/\.js$/, `${marker}.js`)])
  )
  let count = 0
  for (const [name, text] of graph) {
    let updated = patch(text)
    if (text !== updated) count++
    for (const [oldName, newName] of mapping) updated = updated.split(oldName).join(newName)
    await writeFile(path.join(assets, mapping.get(name)), updated)
  }
  if (!count) throw new Error('No startup code optimized')
  for (const [oldName, newName] of mapping) html = html.split(oldName).join(newName)
  await writeFile(indexPath, html)
  console.log(`Optimized ${count} startup function; ${graph.size} reachable JS modules: ${target}`)
}

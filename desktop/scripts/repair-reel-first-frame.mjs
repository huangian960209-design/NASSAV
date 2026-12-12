// Apply the source frame-presentation guard to the existing desktop bundle.
import { readFile, readdir, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const packages = path.join(root, 'vue_frontend/node_modules/.pnpm')
const parserPackage = (await readdir(packages)).find(name => name.startsWith('@babel+parser@'))
if (!parserPackage) throw new Error('Vue build parser is missing')
const require = createRequire(import.meta.url)
const { parse } = require(path.join(packages, parserPackage, 'node_modules/@babel/parser'))
const helperName = 'reel-frame-presentation-20261127b.js'
const helper = await readFile(path.join(root, 'vue_frontend/src/lib/reel-frame-presentation.js'), 'utf8')
const marker = '-frame20261127b'
const targets = [
  path.join(root, 'desktop/build/native-runtime/frontend/dist'),
  path.join(root, 'desktop/release/win-unpacked/resources/runtime/frontend/dist'),
  path.join(root, 'desktop/release-caption-fixed/win-unpacked/resources/runtime/frontend/dist'),
  'C:/Users/huang/AppData/Local/NASSAV/runtime/0.2.0/frontend/dist',
]

function patch(code) {
  if (!code.includes('video seek failed')) return code
  const previouslyPatched = code.includes('__nassavFrameHold')
  const ast = parse(code, { sourceType: 'module' })
  const functions = []
  function walk(node) {
    if (!node || typeof node !== 'object') return
    if (node.type === 'FunctionDeclaration') functions.push(node)
    for (const value of Object.values(node)) {
      if (Array.isArray(value)) value.forEach(walk)
      else if (value && typeof value === 'object') walk(value)
    }
  }
  walk(ast.program)
  const text = node => code.slice(node.start, node.end)
  const seeks = functions.filter(node => text(node).includes('video seek failed') && node.end - node.start < 1200)
  if (seeks.length !== 1) throw new Error('Cannot identify seek waiter')
  const seekName = seeks[0].id.name
  const prepares = functions.filter(node => node.async && node.params.length === 3 && text(node).includes(`await ${seekName}(`))
  const loaders = functions.filter(node => node.async && node.params.length === 2 &&
    prepares.some(prepare => text(prepare).includes(`await ${node.id.name}(`)) && text(node).includes('.load()'))
  const cancels = functions.filter(node => node.end - node.start < 1200 && text(node).includes('.removeAttribute("src")') && text(node).includes('.pause()') &&
    loaders.some(loader => text(loader).includes(`${node.id.name}(`)))
  if (prepares.length !== 1 || cancels.length !== 1) throw new Error(`Cannot uniquely identify reel preparation functions: prepare=${prepares.map(n => n.id.name)}, cancel=${cancels.map(n => n.id.name)}`)
  const prepare = prepares[0]
  const video = prepare.params[0].name
  const pause = `${video}.pause()`
  let prepared = text(prepare)
  if (!prepared.includes(pause)) throw new Error('Preparation pause anchor missing')
  const opening = prepare.body.start - prepare.start + 1
  if (!previouslyPatched) {
    prepared = prepared.slice(0, opening) + `__nassavFrameHold(${video});` + prepared.slice(opening)
    prepared = prepared.replace(pause, `(${pause},__nassavFramePresent(${video}))`)
  }
  const cancel = cancels[0]
  const edits = [
    { start: prepare.start, end: prepare.end, value: prepared },
    previouslyPatched
      ? { start: cancel.start, end: cancel.end, value: text(cancel).replace(`__nassavFrameHold(${cancel.params[0].name});`, `__nassavFrameHold(${cancel.params[0].name},true);`) }
      : { start: cancel.body.start + 1, end: cancel.body.start + 1, value: `__nassavFrameHold(${cancel.params[0].name},true);` },
  ].sort((a, b) => b.start - a.start)
  for (const edit of edits) code = code.slice(0, edit.start) + edit.value + code.slice(edit.end)
  if (previouslyPatched) code = code.replace(/from"\.\/reel-frame-presentation-[^"]+\.js"/, `from"./${helperName}"`)
  else code = `import{holdReelFrame as __nassavFrameHold,presentReelFrame as __nassavFramePresent}from"./${helperName}";\n` + code
  parse(code, { sourceType: 'module' })
  return code
}

for (const target of targets) {
  const assets = path.join(target, 'assets')
  const files = (await readdir(assets)).filter(name => name.endsWith('.js') && !name.includes(marker) && name !== helperName)
  const mapping = new Map(files.map(name => [name, name.startsWith('reel-frame-presentation-') ? helperName : name.replace(/\.js$/, `${marker}.js`)]))
  let count = 0
  for (const [beforeName, afterName] of mapping) {
    const before = await readFile(path.join(assets, beforeName), 'utf8')
    let after = patch(before)
    if (before !== after) count++
    for (const [oldName, newName] of mapping) after = after.split(oldName).join(newName)
    await writeFile(path.join(assets, afterName), after)
  }
  if (!count) throw new Error(`No player bundles repaired: ${target}`)
  await writeFile(path.join(assets, helperName), helper)
  const index = path.join(target, 'index.html')
  let html = await readFile(index, 'utf8')
  for (const [oldName, newName] of mapping) html = html.split(oldName).join(newName)
  await writeFile(index, html)
  console.log(`Repaired ${count} player bundles: ${target}`)
}

// Compile the editable SFC against the preserved application's Vue and stores.
// The host already collects X playback insights; do not attach a second tracker.
export function buildXVideoDetail(source, { compiler, parse, original, entryCode }) {
  const ast = parse(original, { sourceType: 'module' })
  const imports = ast.program.body.filter((node) => node.type === 'ImportDeclaration')
  const entry = imports.find((node) => /\/index-/.test(node.source.value))?.source.value
  const collection = imports.find((node) => /\/AddToCollectionMenu-/.test(node.source.value))
    ?.source.value
  const spinner = imports.find((node) => /\/LoadingSpinner-/.test(node.source.value))?.source.value
  if (!entry || !collection || !spinner || !original.includes('__name:"XVideoDetailView"'))
    throw new Error('Cannot identify preserved X detail dependencies')
  const aliases = {
    computed: 'c',
    onBeforeUnmount: 'q',
    ref: 'z',
    watch: 'l',
    useRouter: 'L',
    xVideoApi: 'aU',
    useToastStore: 'G',
    ConfirmDialog: 'I',
    createElementVNode: 'e',
    openBlock: 'o',
    createElementBlock: 'g',
    createTextVNode: 'i',
    createCommentVNode: 'h',
    toDisplayString: 't',
    normalizeStyle: 'n',
    normalizeClass: 'x',
    createBlock: 'd',
    vModelText: 'U',
    withDirectives: 'H',
    createVNode: 's',
  }
  const available = new Set(
    parse(entryCode, { sourceType: 'module' })
      .program.body.filter((node) => node.type === 'ExportNamedDeclaration')
      .flatMap((node) => node.specifiers.map((item) => item.exported.name))
  )
  if (!Object.values(aliases).every((name) => available.has(name)))
    throw new Error('X detail runtime exports changed')
  const prepared = source
    .replace(/import \{ usePlaybackInsights \}[^\n]*\n/, '')
    .replace(/usePlaybackInsights\(\(\) => `x:\$\{props.videoId\}`, player\)\r?\n/, '')
  const { descriptor } = compiler.parse(prepared)
  const compiled = compiler.compileScript(descriptor, {
    id: 'x-video-detail',
    inlineTemplate: true,
  }).content
  const generated = parse(compiled, { sourceType: 'module' })
  const edits = []
  for (const node of generated.program.body) {
    if (node.type !== 'ImportDeclaration') continue
    let replacement = ''
    if (node.source.value === '../styles/x-video-detail.css') {
      // Loaded by the shared host stylesheet entry.
    } else {
      const bindings = []
      for (const item of node.specifiers) {
        const name = item.type === 'ImportDefaultSpecifier' ? item.local.name : item.imported.name
        const symbol =
          name === 'AddToCollectionMenu'
            ? '_'
            : name === 'StarRatingInput'
              ? 'a'
              : name === 'LoadingSpinner'
                ? 'L'
                : aliases[name]
        if (!symbol) throw new Error(`Unsupported X detail import: ${name}`)
        bindings.push(`${symbol} as ${item.local.name}`)
      }
      const from = /AddToCollectionMenu|StarRatingInput/.test(node.source.value)
        ? collection
        : /LoadingSpinner/.test(node.source.value)
          ? spinner
          : entry
      if (bindings.length)
        replacement += `import {${bindings.join(',')}} from ${JSON.stringify(from)};\n`
    }
    edits.push({ start: node.start, end: node.end, replacement })
  }
  let result = compiled
  for (const edit of edits.reverse())
    result = result.slice(0, edit.start) + edit.replacement + result.slice(edit.end)
  parse(result, { sourceType: 'module' })
  return result
}

// Preserve the packaged player; adapt only its existing scrub handlers.
export function patchProgressScrub(code, { parse, overlaySource }) {
  const ast = parse(code, { sourceType: 'module' })
  const nodes = []
  function walk(node) {
    if (!node || typeof node !== 'object') return
    if (node.type) nodes.push(node)
    for (const value of Object.values(node)) {
      if (Array.isArray(value)) value.forEach(walk)
      else if (value && typeof value === 'object') walk(value)
    }
  }
  walk(ast.program)
  const text = (node) => code.slice(node.start, node.end)
  const unique = (items, label) => {
    if (items.length !== 1) throw new Error(`Cannot uniquely identify scrub ${label}`)
    return items[0]
  }
  const component = unique(nodes.filter((node) => node.type === 'ObjectExpression' &&
    node.properties.some((p) => p.key?.name === '__name' && p.value?.value === 'ProgressScrubPreviewOverlay')), 'overlay')
  const setup = component.properties.find((p) => p.key?.name === 'setup')
  const bindings = unique(nodes.filter((node) => node.type === 'VariableDeclarator' &&
    node.start > setup.start && node.end < setup.end && node.id.type === 'ObjectPattern' &&
    node.id.properties.some((p) => p.key?.name === 'seekMainVideoToPointer')), 'bindings')
  const binding = (name) => bindings.id.properties.find((p) => p.key.name === name).value.name
  const composable = unique(nodes.filter((node) => node.type === 'FunctionDeclaration' &&
    node.id.name === bindings.init.callee.name), 'composable')
  const returned = unique(nodes.filter((node) => node.type === 'ObjectExpression' &&
    node.start > composable.start && node.end < composable.end &&
    node.properties.some((p) => p.key?.name === 'seekMainVideoToPointer')), 'return value')
  const seekName = returned.properties.find((p) => p.key.name === 'seekMainVideoToPointer').value.name
  const seek = unique(nodes.filter((node) => node.type === 'FunctionDeclaration' &&
    node.start > composable.start && node.end < composable.end && node.id.name === seekName), 'seek function')
  const applyCall = seek.body.body[0]?.expression
  if (applyCall?.type !== 'CallExpression' || applyCall.arguments.length !== 2)
    throw new Error('Scrub pointer application changed')
  const apply = unique(nodes.filter((node) => node.type === 'FunctionDeclaration' &&
    node.start > composable.start && node.end < composable.end && node.id.name === applyCall.callee.name), 'pointer function')
  const band = unique(nodes.filter((node) => node.type === 'IfStatement' &&
    node.start > apply.start && node.end < apply.end && node.test.type === 'UnaryExpression' &&
    node.test.argument.type === 'CallExpression' && node.test.argument.arguments.length === 4), 'band guard')
  const props = unique(nodes.filter((node) => node.type === 'ObjectExpression' &&
    node.start > setup.start && node.end < setup.end &&
    node.properties.some((p) => p.key?.name === 'onPointerdown') &&
    node.properties.some((p) => p.key?.name === 'onPointermove')), 'track events')
  const handlersStart = overlaySource.indexOf('let dragPointerId = null')
  const handlersEnd = overlaySource.indexOf('const props', handlersStart)
  if (handlersStart < 0 || handlersEnd < 0) throw new Error('Editable scrub handlers missing')
  const handlers = overlaySource.slice(handlersStart, handlersEnd)
    .replaceAll('seekMainVideoToPointer', binding('seekMainVideoToPointer'))
    .replaceAll('handleScrubPointerMove', binding('handleScrubPointerMove'))
  const edits = [
    { start: setup.body.start + 1, end: setup.body.start + 1, value: handlers },
    { start: seek.params[0].end, end: seek.params[0].end, value: ',__nassavDragging=false' },
    { start: applyCall.end - 1, end: applyCall.end - 1, value: ',__nassavDragging' },
    { start: apply.params[1].end, end: apply.params[1].end, value: ',__nassavDragging=false' },
    { start: band.test.start, end: band.test.start, value: '!__nassavDragging&&' },
  ]
  const events = { onPointerdown: 'startScrub', onPointermove: 'moveScrub', onClick: '()=>{}' }
  for (const [name, handler] of Object.entries(events)) {
    const property = unique(props.properties.filter((p) => p.key?.name === name), name)
    edits.push({ start: property.value.start, end: property.value.end,
      value: `(event)=>{event.stopPropagation();(${handler})(event)}` })
  }
  edits.push({ start: props.end - 1, end: props.end - 1,
    value: ',onPointerup:endScrub,onPointercancel:endScrub,onLostpointercapture:endScrub' })
  const style = unique(props.properties.filter((p) => p.key?.name === 'style'), 'track style')
  edits.push({ start: style.value.start, end: style.value.end,
    value: `[${text(style.value)},{touchAction:"none",userSelect:"none"}]` })
  let result = code
  for (const edit of edits.sort((a, b) => b.start - a.start))
    result = result.slice(0, edit.start) + edit.value + result.slice(edit.end)
  parse(result, { sourceType: 'module' })
  return result
}




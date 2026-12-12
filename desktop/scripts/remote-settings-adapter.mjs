// Extend the preserved settings view using verified AST anchors, not minified names.
export function patchRemoteSettings(code, { parse, pageUrl }) {
  const ast = parse(code, { sourceType: 'module' })
  const nodes = []
  function visit(node) {
    if (!node || typeof node !== 'object') return
    nodes.push(node)
    for (const value of Object.values(node)) {
      if (Array.isArray(value)) value.forEach(visit)
      else if (value && typeof value === 'object') visit(value)
    }
  }
  visit(ast.program)
  const component = (name) =>
    nodes.find(
      (node) =>
        node.type === 'ObjectExpression' &&
        node.properties.some((p) => p.key?.name === '__name' && p.value?.value === name)
    )
  const view = component('SettingsView'),
    sidebar = component('SettingsSidebarMenu')
  const runtime = ast.program.body.find(
    (node) => node.type === 'ImportDeclaration' && /\/index-/.test(node.source.value)
  )
  if (!view || !sidebar || !runtime)
    throw new Error('Remote settings component/runtime anchors missing')
  const within = (node, scope) => node.start > scope.start && node.end < scope.end
  const menus = nodes.filter(
    (node) =>
      within(node, view) &&
      node.type === 'ArrayExpression' &&
      node.elements.some(
        (item) =>
          item?.type === 'ObjectExpression' &&
          item.properties.some((p) => p.key?.name === 'id' && p.value?.value === 'general')
      )
  )
  const active = nodes.filter(
    (node) =>
      within(node, view) &&
      node.type === 'VariableDeclarator' &&
      node.init?.type === 'CallExpression' &&
      node.init.arguments[0]?.value === 'general'
  )
  const allowed = nodes.filter(
    (node) =>
      within(node, view) &&
      node.type === 'NewExpression' &&
      node.callee.name === 'Set' &&
      node.arguments[0]?.type === 'ArrayExpression' &&
      node.arguments[0].elements.some((item) => item.value === 'cookies')
  )
  if (menus.length !== 1 || active.length !== 1 || allowed.length !== 1)
    throw new Error('Remote settings menu selection is not unique')
  if (
    menus[0].elements.some((item) =>
      item.properties?.some((p) => p.value?.value === 'remote-access')
    )
  )
    throw new Error('Remote settings already installed')
  const branch = nodes.filter(
    (node) =>
      within(node, view) &&
      node.type === 'ConditionalExpression' &&
      node.test.type === 'BinaryExpression' &&
      node.test.operator === '===' &&
      node.test.left?.type === 'MemberExpression' &&
      node.test.left.object?.name === active[0].id.name &&
      node.test.left.property?.name === 'value' &&
      node.test.right?.value === 'cookies'
  )
  const icons = nodes.filter(
    (node) =>
      within(node, sidebar) &&
      node.type === 'ConditionalExpression' &&
      node.test.type === 'MemberExpression' &&
      node.test.property?.name === 'svg'
  )
  if (branch.length !== 1 || icons.length !== 1 || icons[0].test.object.type !== 'Identifier')
    throw new Error('Remote settings panel/icon anchors missing')
  const item = icons[0].test.object.name
  const edits = [
    { at: menus[0].end - 1, value: ',{id:"remote-access",name:"遠端存取",svg:true}' },
    { at: allowed[0].arguments[0].end - 1, value: ',"remote-access"' },
    {
      at: branch[0].start,
      value: `${active[0].id.name}.value==="remote-access"?__nyxiaRemoteSettingsH("iframe",{src:${JSON.stringify(pageUrl)},title:"Nyxia 遠端存取設定",class:"w-full min-h-[80dvh] border-0",style:{minHeight:"80dvh"}}):`,
    },
    {
      at: icons[0].start,
      value: `${item}.id==="remote-access"?__nyxiaRemoteSettingsH("svg",{class:"w-6 h-6 shrink-0",viewBox:"0 0 24 24",fill:"none",stroke:"currentColor","aria-hidden":"true"},[__nyxiaRemoteSettingsH("path",{"stroke-width":1.8,d:"M8 4h8v6H8zM4 17h4v4H4zm12 0h4v4h-4zM12 10v4M6 17v-3h12v3"})]):`,
    },
  ].sort((a, b) => b.at - a.at)
  let result = code
  for (const edit of edits) result = result.slice(0, edit.at) + edit.value + result.slice(edit.at)
  result += `\nimport {s as __nyxiaRemoteSettingsH} from ${JSON.stringify(runtime.source.value)};\n`
  parse(result, { sourceType: 'module' })
  return result
}

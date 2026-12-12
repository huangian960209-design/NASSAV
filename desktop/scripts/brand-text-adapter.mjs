const STANDALONE_BRAND_RE = /(?<![A-Za-z0-9_])NASSAV(?![A-Za-z0-9_])/g

function replaceBrandText(value) {
  if (!value || !value.includes('NASSAV')) return value
  if (
    value.startsWith('/nassav') ||
    value.includes('nassav-') ||
    value.includes('nassav:') ||
    value.includes('nassav.') ||
    value.includes('nassav_') ||
    value.includes('nassavDesktop')
  ) {
    return value
  }
  return value
    .replaceAll('登录 NASSAV', 'Welcome to Nyxia')
    .replaceAll('登入 NASSAV', 'Welcome to Nyxia')
    .replaceAll('NASSAV - AV 資源管理', 'Nyxia - 私人媒體管理平台')
    .replaceAll('NASSAV - 视频资源管理', 'Nyxia - 私人媒體管理平台')
    .replace(STANDALONE_BRAND_RE, 'Nyxia')
}

export function patchBrandText(code, { parse }) {
  if (!code.includes('NASSAV')) return code
  const ast = parse(code, { sourceType: 'module' }).program
  const edits = []

  function walk(node, parent) {
    if (!node || typeof node !== 'object') return
    if (
      node.type === 'StringLiteral' &&
      parent?.type !== 'ImportDeclaration' &&
      parent?.type !== 'ExportNamedDeclaration' &&
      parent?.type !== 'ExportAllDeclaration' &&
      !(parent?.type === 'ObjectProperty' && parent.key === node && !parent.computed)
    ) {
      const next = replaceBrandText(node.value)
      if (next !== node.value) {
        edits.push({ start: node.start, end: node.end, text: JSON.stringify(next) })
      }
    }
    for (const value of Object.values(node)) {
      if (Array.isArray(value)) {
        for (const item of value) walk(item, node)
      } else if (value && typeof value === 'object' && typeof value.type === 'string') {
        walk(value, node)
      }
    }
  }

  walk(ast, null)
  if (!edits.length) return code
  edits.sort((a, b) => b.start - a.start)
  let out = code
  for (const edit of edits) {
    out = out.slice(0, edit.start) + edit.text + out.slice(edit.end)
  }
  return out
}

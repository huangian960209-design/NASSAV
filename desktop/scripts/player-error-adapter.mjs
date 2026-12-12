import { shouldReportMediaError } from '../../vue_frontend/src/lib/media-error.js'

export function patchPlayerError(code, { parse }) {
  const marker = '/*nassav-player-error-guard*/'
  if (code.includes(marker)) return code
  const functions = []
  function walk(node) {
    if (!node || typeof node !== 'object') return
    if (node.type === 'FunctionDeclaration') {
      const source = code.slice(node.body.start, node.body.end)
      if (source.length < 2000 && source.includes('影片無法播放，請確認檔案格式或重新下載'))
        functions.push(node)
    }
    for (const value of Object.values(node)) {
      if (Array.isArray(value)) value.forEach(walk)
      else if (value && typeof value === 'object') walk(value)
    }
  }
  walk(parse(code, { sourceType: 'module' }).program)
  if (functions.length !== 1)
    throw new Error('Cannot uniquely identify resource playback error handler')
  const handler = functions[0]
  if (handler.params.length && handler.params[0].type !== 'Identifier')
    throw new Error('Unsupported resource playback error event parameter')
  const event = handler.params[0]?.name || '__nassavMediaError'
  const guard = `${marker}if(!(${shouldReportMediaError.toString()})(${event}?.currentTarget||${event}?.target))return;`
  let patched = code.slice(0, handler.body.start + 1) + guard + code.slice(handler.body.start + 1)
  if (!handler.params.length) {
    const position = code.indexOf('(', handler.id.end) + 1
    patched = patched.slice(0, position) + event + patched.slice(position)
  }
  return patched
}

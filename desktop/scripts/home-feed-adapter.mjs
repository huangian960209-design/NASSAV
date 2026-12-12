// Keep the packaged shell, stores and players; replace only HomeView's default export.
export function patchHomeFeed(code, { parse, entryCode, collectionFile, homeUrl }) {
  const ast = parse(code, { sourceType: 'module' })
  const imports = ast.program.body.filter(node => node.type === 'ImportDeclaration')
  const entry = imports.find(node => /\/index-/.test(node.source.value))
  const card = imports.find(node => /\/ResourceCard-/.test(node.source.value))
  const defaults = ast.program.body.filter(node => node.type === 'ExportNamedDeclaration' &&
    node.specifiers.some(specifier => specifier.exported.name === 'default'))
  const queue = ast.program.body.flatMap(node => node.declarations || []).filter(node =>
    node.init?.type === 'ObjectExpression' && node.init.properties.some(property =>
      property.key?.name === '__name' && property.value?.value === 'DownloadQueueMini'))
  const exports = new Set(parse(entryCode, { sourceType: 'module' }).program.body
    .filter(node => node.type === 'ExportNamedDeclaration')
    .flatMap(node => node.specifiers.map(specifier => specifier.exported.name)))
  const api = { h: 's', ref: 'z', reactive: 'C', computed: 'c', onMounted: 'm',
    onBeforeUnmount: 'q', nextTick: 'B', RouterLink: 'R', useRoute: 'u', resourceApi: 'r', actorApi: 'M', xVideoApi: 'aU',
    useResourceStore: 'E', useQueue: 'a2', useTasks: 'k', usePlaybackProgress: 'T', useToast: 'G', useSettings: 'a',
    displayTitle: 'p', formatDuration: 'f' }
  if (!entry || !card || defaults.length !== 1 || queue.length !== 1 ||
    !code.includes('__name:"HomeView"') ||
    !Object.values(api).every(name => exports.has(name)) ||
    !entryCode.includes('updateStatus:') || !entryCode.includes('submitDownload:'))
    throw new Error('Cannot safely identify the preserved homepage bridge')
  const original = defaults[0]
  const bindings = Object.entries(api).map(([key, value]) => `${key}:__homeHost.${value}`)
  const addition = `\nimport * as __homeHost from ${JSON.stringify(entry.source.value)};
import {createHomeFeed as __createHomeFeed} from ${JSON.stringify(homeUrl)};
import {_ as __HomeCollectionMenu,a as __HomeRatingInput} from ${JSON.stringify(`./${collectionFile}`)};
const __homeFeed=__createHomeFeed({${bindings.join(',')},ResourceCard:${card.specifiers[0].local.name},DownloadQueueMini:${queue[0].id.name},CollectionMenu:__HomeCollectionMenu,RatingInput:__HomeRatingInput});
export {__homeFeed as default};\n`
  const patched = code.slice(0, original.start) + code.slice(original.end) + addition
  parse(patched, { sourceType: 'module' })
  return patched
}

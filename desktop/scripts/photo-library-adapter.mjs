// Compile the existing search component and bridge a new gallery into the preserved shell.
export function buildPhotoBridge({
  compiler,
  parse,
  searchSource,
  entry,
  entryCode,
  pagination,
  photoUrl,
}) {
  const aliases = {
    h: 's',
    ref: 'z',
    computed: 'c',
    watch: 'l',
    onMounted: 'm',
    onBeforeUnmount: 'q',
    nextTick: 'B',
    useRoute: 'u',
    useRouter: 'L',
    CustomSelect: 'a1',
    ConfirmDialog: 'I',
    createElementVNode: 'e',
    openBlock: 'o',
    createElementBlock: 'g',
    createCommentVNode: 'h',
    createVNode: 's',
    normalizeClass: 'x',
    normalizeStyle: 'n',
    toDisplayString: 't',
  }
  const available = new Set(
    parse(entryCode, { sourceType: 'module' })
      .program.body.filter((node) => node.type === 'ExportNamedDeclaration')
      .flatMap((node) => node.specifiers.map((specifier) => specifier.exported.name))
  )
  if (!Object.values(aliases).every((symbol) => available.has(symbol)))
    throw new Error('Photo library runtime exports changed')
  const { descriptor } = compiler.parse(searchSource)
  let code = compiler.compileScript(descriptor, {
    id: 'photo-search',
    inlineTemplate: true,
  }).content
  const imports = parse(code, { sourceType: 'module' }).program.body.filter(
    (node) => node.type === 'ImportDeclaration'
  )
  for (const node of imports.reverse()) {
    if (node.source.value !== 'vue' && node.source.value !== './CustomSelect.vue')
      throw new Error('Unexpected search dependency')
    const bindings = node.specifiers.map((item) => {
      const name = item.type === 'ImportDefaultSpecifier' ? item.local.name : item.imported.name
      if (!aliases[name]) throw new Error(`Unsupported search runtime: ${name}`)
      return `${aliases[name]} as ${item.local.name}`
    })
    code =
      code.slice(0, node.start) +
      `import {${bindings.join(',')}} from ${JSON.stringify(`./${entry}`)};` +
      code.slice(node.end)
  }
  code = code.replace('export default', 'const PhotoSearchBar =')
  const bindings = [
    'h',
    'ref',
    'computed',
    'watch',
    'onMounted',
    'onBeforeUnmount',
    'nextTick',
    'useRoute',
    'useRouter',
    'CustomSelect',
    'ConfirmDialog',
  ]
  code += `\nimport * as __photoHost from ${JSON.stringify(`./${entry}`)};
import {R as __PhotoPagination} from ${JSON.stringify(`./${pagination}`)};
import {createPhotoLibrary as __createPhotoLibrary} from ${JSON.stringify(photoUrl)};
export default __createPhotoLibrary({${bindings.map((name) => `${name}:__photoHost.${aliases[name]}`).join(',')},SearchBar:PhotoSearchBar,Pagination:__PhotoPagination});\n`
  parse(code, { sourceType: 'module' })
  return code
}

export function patchPhotoEntry(code, { parse, bridge }) {
  const ast = parse(code, { sourceType: 'module' })
  const navbars = []
  function walk(node) {
    if (!node || typeof node !== 'object') return
    if (
      node.type === 'ObjectExpression' &&
      node.properties.some(
        (property) => property.key?.name === '__name' && property.value?.value === 'Navbar'
      )
    )
      navbars.push(node)
    for (const value of Object.values(node)) {
      if (Array.isArray(value)) value.forEach(walk)
      else if (value && typeof value === 'object') walk(value)
    }
  }
  walk(ast.program)
  if (navbars.length !== 1) throw new Error('Cannot uniquely identify photo library navigation')
  const nav = navbars[0]
  let source = code.slice(nav.start, nav.end)
  // Exact, scoped anchors intentionally fail closed when the retained shell changes.
  const edits = [
    [
      'A=R(t.path==="/x"||t.path.startsWith("/x/")?"x":"resources")',
      'A=R(t.path.startsWith("/photos")?"photos":t.path==="/x"||t.path.startsWith("/x/")?"x":"resources")',
    ],
    ['O=R(A.value==="x"?120:240)', 'O=R(A.value==="resources"?240:120)'],
    [
      'S()?A.value="x":x()&&(A.value="resources")',
      't.path.startsWith("/photos")?A.value="photos":S()?A.value="x":x()&&(A.value="resources")',
    ],
    [
      'V=be(()=>A.value==="x"?se:G),Q=()=>x()||S()',
      'V=be(()=>A.value==="photos"?[{path:"/photos",name:"全部照片",icon:"grid"},{path:"/photos/favorites",name:"收藏照片",icon:"list"},{path:"/photos/albums",name:"相簿",icon:"layers"}]:A.value==="x"?se:G),Q=()=>x()||S()||t.path.startsWith("/photos")',
    ],
    [
      'Te==="/x"?t.path==="/x":t.path.startsWith(Te)',
      'Te==="/x"?t.path==="/x":Te==="/photos"?t.path==="/photos":t.path.startsWith(Te)',
    ],
    [
      'function ye(){if(sw(),A.value==="x"){A.value="resources",n.push("/resources");return}A.value="x",n.push("/x")}',
      'function ye(){sw();const modes=["resources","x","photos"];A.value=modes[(modes.indexOf(A.value)+1)%3];n.push(A.value==="resources"?"/resources":A.value==="x"?"/x":"/photos")}',
    ],
    [
      'title:A.value==="x"?"切換回資源庫":"切換到 X 影片"',
      'title:A.value==="photos"?"切換到資源庫":A.value==="x"?"切換到照片庫":"切換到 X 影片"',
    ],
    [
      'Ee(A.value==="x"?"X 影片":"資源庫")',
      'Ee(A.value==="photos"?"照片庫":A.value==="x"?"X 影片":"資源庫")',
    ],
  ]
  for (const [before, after] of edits) {
    if (source.split(before).length !== 2)
      throw new Error(`Photo navigation anchor missing or ambiguous: ${before.slice(0, 70)}`)
    source = source.replace(before, after)
  }
  let result = code.slice(0, nav.start) + source + code.slice(nav.end)
  const boot = [...result.matchAll(/([\w$]+)\.use\(([\w$]+)\);\1\.mount\("#app"\);/g)]
  if (boot.length !== 1) throw new Error('Photo route bootstrap missing')
  const [, , router] = boot[0]
  const routes = `for(const path of ["/photos","/photos/favorites","/photos/albums","/photos/recent"])${router}.addRoute({path,component:()=>import(${JSON.stringify(`./${bridge}`)})});`
  result = result.slice(0, boot[0].index) + routes + result.slice(boot[0].index)
  parse(result, { sourceType: 'module' })
  return result
}

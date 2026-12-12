// Add the insights route and label existing players without replacing the packaged app.
export function patchEntry(code, { parse, hostUrl, pageUrl }) {
  const ast = parse(code, { sourceType: 'module' })
  const functions = []
  const calls = []
  const sockets = []
  function walk(node) {
    if (!node || typeof node !== 'object') return
    if (node.type === 'FunctionDeclaration') functions.push(node)
    if (node.type === 'CallExpression') calls.push(node)
    if (
      node.type === 'NewExpression' &&
      node.callee.type === 'Identifier' &&
      node.callee.name === 'WebSocket'
    )
      sockets.push(node)
    for (const value of Object.values(node)) {
      if (Array.isArray(value)) value.forEach(walk)
      else if (value && typeof value === 'object') walk(value)
    }
  }
  walk(ast.program)
  const text = (node) => code.slice(node.start, node.end)
  const progress = functions.filter((node) => {
    const source = text(node)
    return (
      node.params.length === 3 &&
      source.includes('increment_watch_count') &&
      source.includes('pagehide') &&
      source.length < 9000
    )
  })
  if (progress.length !== 1) throw new Error('Cannot uniquely identify packaged playback progress')
  const progressFunction = progress[0]
  const [target, video] = progressFunction.params.map((node) => node.name)
  const scoped = calls.filter(
    (node) => node.start > progressFunction.start && node.end < progressFunction.end
  )
  const watcher = scoped.find(
    (node) =>
      node.callee.type === 'Identifier' &&
      node.arguments[0]?.name === video &&
      node.arguments[1]?.type === 'ArrowFunctionExpression'
  )
  const unmount = scoped.find(
    (node) =>
      node.callee.type === 'Identifier' &&
      node.arguments[0]?.type === 'ArrowFunctionExpression' &&
      text(node.arguments[0]).includes('.removeEventListener("pagehide"')
  )
  const unwrap = text(progressFunction).match(
    new RegExp(`const [\\w$]+=([\\w$]+)\\(${target}\\),[\\w$]+=${video}\\.value`)
  )?.[1]
  if (!watcher || !unmount || !unwrap) throw new Error('Packaged player lifecycle anchors missing')
  const label = `${watcher.callee.name}([()=>${unwrap}(${target}),()=>${unwrap}(${video})],([key,element],previous)=>{if(previous?.[1]&&previous[1]!==element)delete previous[1].dataset.nassavInsightsTarget;if(element)element.dataset.nassavInsightsTarget=String(key||"")},{immediate:true,flush:"post"});${unmount.callee.name}(()=>{const element=${unwrap}(${video});if(element)delete element.dataset.nassavInsightsTarget});`
  const interceptors = calls.filter(
    (node) =>
      node.callee.type === 'MemberExpression' &&
      text(node.callee).endsWith('.interceptors.response.use')
  )
  if (interceptors.length !== 1)
    throw new Error('Cannot uniquely identify packaged API interceptor')
  const interceptor = interceptors[0]
  const apiClient = text(interceptor.callee.object.object.object)
  const response = interceptor?.arguments[0]
  if (
    !response ||
    response.type !== 'ArrowFunctionExpression' ||
    response.body.type !== 'BlockStatement'
  )
    throw new Error('Packaged API interceptor missing')
  const responseName = response.params[0].name
  const record = `try{const envelope=${responseName}.data;if(${responseName}.status>=200&&${responseName}.status<300&&envelope&&(envelope.code===0||envelope.code>=200&&envelope.code<300))window.dispatchEvent(new CustomEvent("nassav:insights:api",{detail:{config:${responseName}.config,result:envelope.data}}))}catch{}`
  const boot = [...code.matchAll(/([\w$]+)\.use\(([\w$]+)\);\1\.mount\("#app"\);/g)]
  const vnodeCalls = calls.filter(
    (node) =>
      node.callee.type === 'Identifier' &&
      node.arguments[1]?.type === 'ObjectExpression' &&
      node.arguments[1].properties.some(
        (property) => property.key?.name === 'to' && property.value?.value === '/recommendations'
      )
  )
  const vnodeNames = [...new Set(vnodeCalls.map((node) => node.callee.name))]
  const vnode = vnodeNames.length === 1 ? vnodeNames[0] : null
  if (boot.length !== 1 || !vnode) throw new Error('Packaged app/router bootstrap missing')
  const [anchor, app, router] = boot[0]
  const route = `${router}.addRoute({path:"/insights",name:"Insights",component:{render(){return ${vnode}("iframe",{"data-nassav-insights":"",src:${JSON.stringify(pageUrl)},title:"觀看洞察",allow:"fullscreen; clipboard-write",allowfullscreen:true,style:{width:"100%",height:"calc(100dvh - 3rem)",border:"0",display:"block",background:"transparent"}})}}});import(${JSON.stringify(hostUrl)}).then(async module=>{__nassavTaskSocket=module.createTaskSocket;await module.initializeRemoteAccess(${apiClient});try{module.install({router:${router}})}catch(error){console.warn("Insights unavailable",error)}${app}.use(${router});${app}.mount("#app")}).catch(()=>{const root=document.querySelector("#app");if(root)root.textContent="無法載入連線設定，請重新開啟影片庫。"});`
  const edits = [
    ...sockets.map((node) => ({
      start: node.start,
      end: node.callee.end,
      value: '__nassavTaskSocket',
    })),
    { start: progressFunction.body.start + 1, end: progressFunction.body.start + 1, value: label },
    { start: response.body.start + 1, end: response.body.start + 1, value: record },
    { start: boot[0].index, end: boot[0].index + anchor.length, value: route },
  ].sort((a, b) => b.start - a.start)
  let result = code
  for (const edit of edits)
    result = result.slice(0, edit.start) + edit.value + result.slice(edit.end)
  if (result.includes('__nassavTaskSocket') && code.includes('__nassavTaskSocket'))
    throw new Error('Remote socket bootstrap already exists')
  result = 'let __nassavTaskSocket=(...args)=>new WebSocket(...args);\n' + result
  parse(result, { sourceType: 'module' })
  return result
}

export function discoverDependencies(code, available) {
  return [
    ...new Set(
      [...code.matchAll(/["'](?:\.\/|assets\/)?([^"'\\/]+\.js)["']/g)]
        .map((match) => match[1])
        .filter((name) => available.has(name))
    ),
  ]
}

// Ask the original sidebar glass controller to remeasure after inserting a route.
// Its container can keep the same height, so ResizeObserver alone misses the move.
export function patchNavigationRefresh(code, { parse }) {
  const ast = parse(code, { sourceType: 'module' })
  const matches = []
  function walk(node) {
    if (!node || typeof node !== 'object') return
    if (node.type === 'VariableDeclaration') {
      for (const declaration of node.declarations) {
        if (declaration.id.type !== 'ObjectPattern' || declaration.init?.type !== 'CallExpression')
          continue
        const options = declaration.init.arguments[0]
        if (
          options?.type !== 'ObjectExpression' ||
          !options.properties.some(
            (property) =>
              property.key?.name === 'activeSelector' &&
              property.value?.value === '.nav-item.active'
          )
        )
          continue
        const refresh = declaration.id.properties.find(
          (property) => property.key?.name === 'refresh'
        )?.value?.name
        if (refresh) matches.push({ end: node.end, refresh })
      }
    }
    for (const value of Object.values(node)) {
      if (Array.isArray(value)) value.forEach(walk)
      else if (value && typeof value === 'object') walk(value)
    }
  }
  walk(ast.program)
  const exports = ast.program.body
    .filter((node) => node.type === 'ExportNamedDeclaration')
    .flatMap((node) => node.specifiers)
  const mounted = exports.find((specifier) => specifier.exported.name === 'm')?.local.name
  const unmounted = exports.find((specifier) => specifier.exported.name === 'D')?.local.name
  if (matches.length !== 1 || !mounted || !unmounted)
    throw new Error('Sidebar glass refresh anchors missing')
  const { end, refresh } = matches[0]
  const event = JSON.stringify('nassav:insights:navigation-changed')
  const insertion = `${mounted}(()=>document.addEventListener(${event},${refresh}));${unmounted}(()=>document.removeEventListener(${event},${refresh}));`
  const result = code.slice(0, end) + insertion + code.slice(end)
  parse(result, { sourceType: 'module' })
  return result
}

export function patchSettingsNavigation(code, { parse }) {
  const edits = [
    ['{id:"extensions",name:"擴充功能",svg:!0}', '{id:"extensions",name:"擴充功能",icon:"🧩"}'],
    [
      '{key:1,class:"text-xl leading-none"}',
      '{key:1,class:"inline-flex h-6 w-6 shrink-0 items-center justify-center text-xl leading-none"}',
    ],
    [
      'flex w-full items-center gap-3 rounded-lg px-4 py-3 text-left transition-colors duration-200',
      'flex min-h-12 w-full items-center gap-3 rounded-lg px-4 py-3 text-left transition-colors duration-200',
    ],
  ]
  if (!code.includes('__name:"SettingsSidebarMenu"'))
    throw new Error('Settings menu anchor missing')
  let result = code
  for (const [before, after] of edits) {
    if (result.split(before).length !== 2)
      throw new Error('Settings menu alignment anchor is not unique')
    result = result.replace(before, after)
  }
  parse(result, { sourceType: 'module' })
  return result
}

export function patchExtensionDownloadPanel(code, { parse }) {
  if (!code.includes('__name:"ExtensionDownloadPanel"'))
    throw new Error('Extension panel anchor missing')
  const before = 'class:"space-y-6 text-text-primary"'
  if (code.split(before).length !== 2)
    throw new Error('Extension panel surface anchor is not unique')
  const result = code
    .replace(before, 'class:"extension-download-panel"')
    .replace(
      '此套件由專案內的 TwitterMediaHarvest 原始碼編譯。修改原始碼後，需重新打包並更新下載檔。',
      '支援 Chrome 與 Edge。下載套件後，請依照下方步驟安裝。'
    )
  parse(result, { sourceType: 'module' })
  return result
}

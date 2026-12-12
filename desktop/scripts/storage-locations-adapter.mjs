// Attach the new directory form to the existing packaged storage panel.
export function patchStoragePanel(code, { parse, entryCode, moduleUrl }) {
 const ast = parse(code, {sourceType:'module'})
 const entry = ast.program.body.find(n=>n.type==='ImportDeclaration' && /\/index-/.test(n.source.value))
 const component = ast.program.body.flatMap(n=>n.declarations || []).find(n=>n.init?.type==='ObjectExpression' && n.init.properties.some(p=>p.key?.name==='__name' && p.value?.value==='StorageDataPanel'))
 if(!component) return null
 if(!entry) throw new Error('Storage panel runtime missing')
 const runtime = parse(entryCode,{sourceType:'module'})
 const api = runtime.program.body.flatMap(n=>n.declarations || []).find(n=>n.init?.type==='ObjectExpression' && n.init.properties.some(p=>p.key?.name==='getPaths') && entryCode.slice(n.start,n.end).includes('/storage/paths'))
 const exported = runtime.program.body.filter(n=>n.type==='ExportNamedDeclaration').flatMap(n=>n.specifiers).find(s=>s.local.name===api?.id.name)?.exported.name
 if(!exported) throw new Error('Storage API bridge missing')
 const name=component.id.name
 const result=code+`\nimport * as __storageRuntime from ${JSON.stringify(entry.source.value)};
import {createStorageLocations} from ${JSON.stringify(moduleUrl)};
const __storageExtra=createStorageLocations({h:__storageRuntime.s,ref:__storageRuntime.z,onMounted:__storageRuntime.m,api:__storageRuntime.${exported},useToast:__storageRuntime.G});
const __storageSetup=${name}.setup;
${name}.setup=(props,context)=>{const render=__storageSetup(props,context);return (...args)=>{const panel=render(...args);if(!Array.isArray(panel.children))throw new Error('Storage panel layout changed');const children=[...panel.children];const stats=children[3];const cards=stats?.children?.[0];if(cards?.props?.class?.includes('xl:grid-cols-4')){children[3]={...stats,children:stats.children.slice(1),dynamicChildren:null};children.splice(1,0,cards);children.splice(4,0,__storageRuntime.s(__storageExtra))}else{children.splice(3,0,__storageRuntime.s(__storageExtra))}panel.children=children;panel.dynamicChildren=null;return panel}};\n`
 parse(result,{sourceType:'module'})
 return result
}

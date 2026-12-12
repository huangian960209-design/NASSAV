// Usage: node desktop/scripts/install-storage-locations.mjs [--apply]
// Deploy directory configuration support; does not alter saved paths or move data.
import {readFile,writeFile,copyFile,access} from 'node:fs/promises'
import path from 'node:path'
const source=path.resolve('django_backend')
const targets=[path.resolve('desktop/build/native-runtime/backend/app'),'C:/Users/huang/AppData/Local/NASSAV/runtime/0.2.0/backend/app']
const read=async file=>(await readFile(file,'utf8')).replaceAll('\r\n','\n')
function classBounds(code){const a=code.indexOf('class StoragePathsView(');const b=code.indexOf('\ndef _serialize_resource_obj',a);if(a<0||b<a)throw new Error('Storage endpoint missing');return [a,b]}
const sourceViews=await read(path.join(source,'nassav/views.py'));const [a,b]=classBounds(sourceViews)
for(const target of targets){
 const file=path.join(target,'nassav/views.py');const views=await read(file);const [c,d]=classBounds(views)
 const settingsFile=path.join(target,'django_project/settings.py');let settings=await read(settingsFile)
 if(!settings.includes('_apply_storage_locations(globals())'))settings+='\nfrom nassav.storage_locations import apply_locations as _apply_storage_locations\n_apply_storage_locations(globals())\n'
 const photoFile=path.join(target,'nassav/photo_library.py');const photo=(await read(photoFile)).replace('root = Path(settings.RESOURCE_DIR) / "photos"','root = Path(getattr(settings, "PHOTO_DIR", Path(settings.RESOURCE_DIR) / "photos"))')
 const edits=[[file,views.slice(0,c)+sourceViews.slice(a,b)+views.slice(d)],[settingsFile,settings],[photoFile,photo]]
 const files=['nassav/storage_locations.py','nassav/storage_paths.py','nassav/subtitles/files.py','nassav/subtitles/engine.py','nassav/subtitles/service.py','nassav/subtitle_views.py']
 if(process.argv.includes('--apply')){
  for(const [filename,code] of edits){try{await access(filename+'.storage-base')}catch{await copyFile(filename,filename+'.storage-base')}await writeFile(filename,code)}
  for(const relative of files){const filename=path.join(target,relative);try{await access(filename+'.storage-base')}catch{try{await copyFile(filename,filename+'.storage-base')}catch(e){if(e.code!=='ENOENT')throw e}}await copyFile(path.join(source,relative),filename)}
 }
 console.log(`${process.argv.includes('--apply')?'Updated':'Validated'} storage directories: ${target}`)
}

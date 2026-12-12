// Usage: node desktop/scripts/install-video-delete.mjs [--apply]
// Patch only deletion and stream lifecycle; never delete user media during installation.
import { readFile, writeFile, access, copyFile } from 'node:fs/promises'
import path from 'node:path'
const source = path.resolve('django_backend/nassav')
const targets = [path.resolve('desktop/build/native-runtime/backend/app/nassav'), 'C:/Users/huang/AppData/Local/NASSAV/runtime/0.2.0/backend/app/nassav']
const read = async file => (await readFile(file,'utf8')).replaceAll('\r\n','\n')
const streamSource = await read(path.join(source,'xvideo/views.py'))
function streamBounds(code) {
 const start=code.indexOf('    async def _iter_file(',code.indexOf('class XVideoStreamView'))
 const end=code.indexOf('    def get(self, request, video_id:',start)
 if(start<0||end<start)throw new Error('Unknown stream lifecycle')
 return [start,end]
}
const [a,b]=streamBounds(streamSource)
for(const target of targets){
 const viewsFile=path.join(target,'views.py'), xFile=path.join(target,'xvideo/views.py')
 const views=await read(viewsFile), x=await read(xFile)
 const [c,d]=streamBounds(x)
 let patched=views.replaceAll('mp4_path.unlink()', 'unlink_video_file(mp4_path)')
 if(!patched.includes('from nassav.video_file_deletion import unlink_video_file'))patched='from nassav.video_file_deletion import unlink_video_file\n'+patched
 const anchor='            deleted_files = []\n            for p in cover_candidates:'
 patched=patched.replace(anchor,'            deleted_files = []\n            if mp4_path.exists():\n                unlink_video_file(mp4_path)\n                deleted_files.append(mp4_path.name)\n            for p in cover_candidates:')
 const edits=[[viewsFile,patched],[xFile,x.slice(0,c)+streamSource.slice(a,b)+x.slice(d)]]
 if(process.argv.includes('--apply')){
  for(const [file,code]of edits){try{await access(file+'.stream-delete-base')}catch{await copyFile(file,file+'.stream-delete-base')}await writeFile(file,code)}
  for(const name of ['video_file_deletion.py','video_stream_registry.py']){
   const file=path.join(target,name)
   try{await access(file+'.stream-delete-base')}catch{await copyFile(file,file+'.stream-delete-base')}
   await copyFile(path.join(source,name),file)
  }
 }
 console.log(`${process.argv.includes('--apply')?'Updated':'Validated'} video stream deletion: ${target}`)
}

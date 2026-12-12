import { spawn } from 'node:child_process'
import { copyFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import pngToIco from 'png-to-ico'

const scriptDir = path.dirname(fileURLToPath(import.meta.url))
const buildDir = path.resolve(scriptDir, '..', 'build')
const sourcePath = path.join(buildDir, 'icon.png')
const normalizedPath = path.join(buildDir, '.icon-normalized.png')
const icoPath = path.join(buildDir, 'icon.ico')
const frontendPublicDir = path.resolve(scriptDir, '..', '..', 'vue_frontend', 'public')

async function runFfmpeg(args) {
  await new Promise((resolve, reject) => {
    const child = spawn('ffmpeg', args, { stdio: 'inherit', windowsHide: true })
    child.once('error', reject)
    child.once('close', (code) => {
      if (code === 0) {
        resolve()
        return
      }
      reject(new Error(`ffmpeg exited with code ${code ?? 'unknown'}`))
    })
  })
}

// Cursor-exported artwork may be JPEG despite a .png extension; key out the flat black matte.
// Remove the flat black matte while keeping the purple tray and card glow.
const colorKey = 'format=rgba,colorkey=0x000000:0.22:0.12'
await runFfmpeg([
  '-y',
  '-i',
  sourcePath,
  '-vf',
  colorKey,
  '-frames:v',
  '1',
  '-update',
  '1',
  normalizedPath,
])

const ico = await pngToIco(normalizedPath)
await writeFile(icoPath, ico)
const rendererDir = path.resolve(scriptDir, '..', 'src', 'renderer')
await copyFile(normalizedPath, path.join(buildDir, 'brand-mark.png'))
await copyFile(normalizedPath, path.join(rendererDir, 'brand-mark.png'))
await copyFile(normalizedPath, path.join(frontendPublicDir, 'brand-mark.png'))
await copyFile(icoPath, path.join(frontendPublicDir, 'favicon.ico'))
console.log(`Wrote ${icoPath} (${ico.length} bytes)`)

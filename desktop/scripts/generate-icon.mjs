import { existsSync } from 'node:fs'
import { copyFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import pngToIco from 'png-to-ico'

const scriptDir = path.dirname(fileURLToPath(import.meta.url))
const buildDir = path.resolve(scriptDir, '..', 'build')
const sourcePath = path.join(buildDir, 'icon.png')
const brandMarkPath = path.join(buildDir, 'brand-mark.png')
const icoPath = path.join(buildDir, 'icon.ico')
const rendererDir = path.resolve(scriptDir, '..', 'src', 'renderer')

const ico = await pngToIco(sourcePath)
await writeFile(icoPath, ico)

const markSource = existsSync(brandMarkPath) ? brandMarkPath : sourcePath
await copyFile(markSource, path.join(rendererDir, 'brand-mark.png'))
console.log(`Wrote ${icoPath} (${ico.length} bytes)`)

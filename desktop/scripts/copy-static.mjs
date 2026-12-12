import { copyFile, cp, mkdir } from 'node:fs/promises'
import { createRequire } from 'node:module'
import path from 'node:path'

const source = path.resolve('src/renderer')
const target = path.resolve('dist/renderer')

await mkdir(target, { recursive: true })
await cp(source, target, { recursive: true })
await copyFile(path.resolve('build', 'icon.ico'), path.join(target, 'icon.ico'))

// Package the existing Agent and its one production dependency inside app.asar.
const remoteRoot = path.resolve('../remote-access')
const remoteOutput = path.resolve('dist/remote-access')
await mkdir(remoteOutput, { recursive: true })
for (const folder of ['agent', 'shared', 'desktop', 'cloud']) {
  await cp(path.join(remoteRoot, folder), path.join(remoteOutput, folder), {
    recursive: true,
    filter: (file) => !file.includes('.wrangler') && !file.includes('.dev.vars'),
  })
}
await copyFile(path.join(remoteRoot, 'package.json'), path.join(remoteOutput, 'package.json'))
const remoteRequire = createRequire(path.join(remoteRoot, 'package.json'))
const wsRoot = path.dirname(remoteRequire.resolve('ws/package.json'))
await cp(wsRoot, path.join(remoteOutput, 'node_modules/ws'), { recursive: true, dereference: true })

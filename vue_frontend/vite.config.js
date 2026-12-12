import { defineConfig } from 'vite'
import { fileURLToPath } from 'node:url'
import { assertCurrentFrontend } from '../desktop/scripts/frontend-replacement-guard.mjs'

const currentFrontend = fileURLToPath(new URL('./dist', import.meta.url))

const backend = new URL(process.env.NASSAV_VITE_BACKEND_URL || 'http://127.0.0.1:9790')
if (
  !['http:', 'https:'].includes(backend.protocol) ||
  backend.pathname !== '/' ||
  backend.search ||
  backend.hash ||
  backend.username ||
  backend.password
) {
  throw new Error('NASSAV_VITE_BACKEND_URL must be an HTTP(S) origin')
}
const websocketBackend = new URL(backend)
websocketBackend.protocol = backend.protocol === 'https:' ? 'wss:' : 'ws:'

export default defineConfig({
  root: currentFrontend,
  publicDir: false,
  plugins: [
    {
      name: 'current-frontend-only',
      buildStart() {
        throw new Error(
          'Use pnpm run build; directly rebuilding the packaged UI with Vite is disabled.'
        )
      },
      apply: 'build',
    },
    {
      name: 'validate-current-frontend',
      async configureServer() {
        await assertCurrentFrontend(currentFrontend)
      },
      async configurePreviewServer() {
        await assertCurrentFrontend(currentFrontend)
      },
    },
  ],
  server: {
    host: process.env.NASSAV_VITE_HOST || '127.0.0.1',
    port: 9780,
    strictPort: true,
    proxy: {
      '/nassav/api': {
        target: backend.origin,
        changeOrigin: false,
      },
      '/nassav/ws': {
        target: websocketBackend.origin,
        ws: true,
        changeOrigin: false,
      },
    },
  },
})

import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'
import { fileURLToPath } from 'node:url'
import { pwaPlugin } from './pwa/plugin.js'

const backend = new URL(
  process.env.NYXIA_VITE_BACKEND_URL ||
    process.env.NASSAV_VITE_BACKEND_URL ||
    'http://127.0.0.1:9790'
)
if (
  !['http:', 'https:'].includes(backend.protocol) ||
  backend.pathname !== '/' ||
  backend.search ||
  backend.hash ||
  backend.username ||
  backend.password
) {
  throw new Error('NYXIA_VITE_BACKEND_URL / NASSAV_VITE_BACKEND_URL must be an HTTP(S) origin')
}
const websocketBackend = new URL(backend)
websocketBackend.protocol = backend.protocol === 'https:' ? 'wss:' : 'ws:'

export default defineConfig({
  plugins: [vue(), pwaPlugin()],
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    rollupOptions: {
      input: {
        main: fileURLToPath(new URL('./index.html', import.meta.url)),
        remote: fileURLToPath(new URL('./insights-addon/remote.html', import.meta.url)),
      },
    },
  },
  server: {
    host: process.env.NYXIA_VITE_HOST || process.env.NASSAV_VITE_HOST || '127.0.0.1',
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
  preview: {
    host: process.env.NYXIA_VITE_HOST || process.env.NASSAV_VITE_HOST || '127.0.0.1',
    port: 9780,
    strictPort: true,
  },
})

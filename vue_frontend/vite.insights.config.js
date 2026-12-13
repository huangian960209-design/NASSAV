import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'
import { fileURLToPath } from 'node:url'

export default defineConfig({
  root: fileURLToPath(new URL('./insights-addon', import.meta.url)),
  base: './',
  plugins: [vue()],
  build: {
    outDir: fileURLToPath(new URL('./insights-dist', import.meta.url)),
    emptyOutDir: true,
    manifest: true,
    rollupOptions: {
      preserveEntrySignatures: 'strict',
      input: {
        index: fileURLToPath(new URL('./insights-addon/index.html', import.meta.url)),
        remote: fileURLToPath(new URL('./insights-addon/remote.html', import.meta.url)),
        remoteSettings: fileURLToPath(
          new URL('./insights-addon/remote-settings.html', import.meta.url)
        ),
        host: fileURLToPath(new URL('./insights-addon/host.js', import.meta.url)),
        home: fileURLToPath(new URL('./home-feed/index.js', import.meta.url)),
        photos: fileURLToPath(new URL('./photo-library/index.js', import.meta.url)),
        storageLocations: fileURLToPath(
          new URL('./insights-addon/storage-locations.js', import.meta.url)
        ),
        authSetup: fileURLToPath(new URL('./insights-addon/auth-setup.js', import.meta.url)),
        settingsLayout: fileURLToPath(
          new URL('./insights-addon/settings-layout.js', import.meta.url)
        ),
        settingsStyle: fileURLToPath(
          new URL('./insights-addon/settings-style.js', import.meta.url)
        ),
      },
      output: { entryFileNames: '[name]-[hash].js', chunkFileNames: 'assets/[name]-[hash].js' },
    },
  },
})

import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { fileURLToPath } from 'node:url'

export default defineConfig({
  root: 'web',
  plugins: [react()],
  server: {
    fs: {
      allow: ['web', 'shared', 'node_modules'].map((dir) => fileURLToPath(new URL(dir, import.meta.url))),
    },
  },
  build: {
    outDir: '../dist',
    emptyOutDir: true,
    license: { fileName: 'third-party-licenses.md' },
    // Keep infrequently changed framework code cacheable across product releases.
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            {
              name: 'framework',
              test: /node_modules[\\/](?:react|react-dom|scheduler|react-router|react-router-dom)[\\/]/,
              priority: 20,
            },
            {
              name: 'motion',
              test: /node_modules[\\/](?:motion|framer-motion|motion-dom|motion-utils)[\\/]/,
              priority: 10,
            },
          ],
        },
      },
    },
  },
})

import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import path from 'node:path'
import { copcRangePlugin } from '../scripts/lidar/copc-range-plugin'
export default defineConfig({
  root: path.resolve(__dirname),
  plugins: [react(), copcRangePlugin()],
  optimizeDeps: { exclude: ['maplibre-gl-lidar'] },
  resolve: {
    alias: [
      { find: '@', replacement: path.resolve(__dirname, '../src') },
      // Use the app's MapLibre 6 entry so the standalone bundle emits its tile worker.
      { find: /^maplibre-gl$/, replacement: path.resolve(__dirname, '../src/lib/maplibre-gl-entry.ts') },
    ],
  },
  build: { outDir: path.resolve(__dirname, '../dist-lidar-preview'), emptyOutDir: true, sourcemap: false },
})

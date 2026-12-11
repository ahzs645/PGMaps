import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vitest/config'

// Tests run in Node against the pure modules and the road designer's own code in ../../src.
export default defineConfig({
  resolve: {
    alias: {
      '@pgmaps/geo-toolkit/terrain/terrain': fileURLToPath(
        new URL('../../packages/geo-toolkit/src/terrain/terrain.ts', import.meta.url),
      ),
      '@pgmaps/geo-toolkit/calculations/geo': fileURLToPath(
        new URL('../../packages/geo-toolkit/src/calculations/geo.ts', import.meta.url),
      ),
      '@': fileURLToPath(new URL('../../src', import.meta.url)),
    },
  },
  test: {
    include: ['test/**/*.test.ts'],
    environment: 'node',
  },
})

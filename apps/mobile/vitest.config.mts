import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vitest/config'

// Tests run in Node against the pure modules and the road designer's own code in ../../src.
export default defineConfig({
  resolve: {
    alias: {
      '@pgmaps/geo-toolkit/map-scale': fileURLToPath(
        new URL('../../packages/geo-toolkit/src/map/map-scale.ts', import.meta.url),
      ),
      '@pgmaps/geo-toolkit/export': fileURLToPath(
        new URL('../../packages/geo-toolkit/src/export/csv.ts', import.meta.url),
      ),
      '@pgmaps/geo-toolkit/scales/color': fileURLToPath(
        new URL('../../packages/geo-toolkit/src/scales/color.ts', import.meta.url),
      ),
      '@pgmaps/geo-toolkit/index-lab/scoring': fileURLToPath(
        new URL('../../packages/geo-toolkit/src/index-lab/scoring.ts', import.meta.url),
      ),
      '@pgmaps/geo-toolkit/format': fileURLToPath(
        new URL('../../packages/geo-toolkit/src/format/index.ts', import.meta.url),
      ),
      'bc-climate/deckgl.mjs': fileURLToPath(
        new URL('../../vendor/bcdatamapper/datascrapers/climate/climatedata-ca/bc-climate/deckgl.mjs', import.meta.url),
      ),
      '@pgmaps/geo-toolkit/stories/storyScene': fileURLToPath(
        new URL('../../packages/geo-toolkit/src/stories/storyScene.ts', import.meta.url),
      ),
      '@pgmaps/geo-toolkit/terrain/terrain': fileURLToPath(
        new URL('../../packages/geo-toolkit/src/terrain/terrain.ts', import.meta.url),
      ),
      '@pgmaps/geo-toolkit/terrain': fileURLToPath(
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

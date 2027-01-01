import path from 'node:path'
import { defineConfig } from 'vitest/config'
import { roadSignArt } from './scripts/road-sign-art-plugin'

export default defineConfig({
  // As the site has it: each road sign's picture by itself.
  plugins: [roadSignArt()],
  resolve: {
    alias: {
      'brandkit/consumer': path.resolve(__dirname, 'vendor/brandkit/src/engine/consumer.js'),
      'brandkit/artwork': path.resolve(__dirname, 'vendor/brandkit/src/engine/artwork.js'),
      'brandkit/fonts': path.resolve(__dirname, 'vendor/brandkit/src/fonts/provider.js'),
      'brandkit/pack/host': path.resolve(__dirname, 'vendor/brandkit/src/pack/host.js'),
      '@firstform/spinnerwheel': path.resolve(__dirname, 'vendor/spinnerwheel/packages/spinner-wheel/src/index.ts'),
      '@hart-ski-hill/ride': path.resolve(__dirname, 'vendor/hart-ski-hill/src/game/rideView.ts'),
      '@hart-ski-hill': path.resolve(__dirname, 'vendor/hart-ski-hill/src/index.ts'),
      'signforge/bc': path.resolve(__dirname, 'vendor/signforge/src/embed/bc.js'),
      '@pgmaps/poster-studio': path.resolve(__dirname, 'packages/geo-toolkit/examples/toolkit-consumer/src/poster'),
      '@': path.resolve(__dirname, 'src'),
      '@pgmaps/geo-toolkit': path.resolve(__dirname, 'packages/geo-toolkit/src'),
    },
  },
  test: {
    environment: 'node',
    // The VIA report's JSON parts render through document-kit's engine, which the page loads with Save & export.
    // React 19 runs `act` only where the environment says it may (`reactAct.setup.ts`).
    setupFiles: ['src/lib/testing/reactAct.setup.ts', 'src/pages/dev-forestry/viaReport/reportEngine.setup.ts'],
    // Only pick up co-located unit tests; tests/e2e/ contains Playwright specs.
    // The forestry regression suite is plain ESM (.mjs) against the real modules.
    // GraphKit's own tests run against its standalone build in the GraphKit repository.
    exclude: ['packages/geo-toolkit/src/graph-kit/**'],
    include: [
      'src/**/*.test.ts',
      'packages/legal-rules/tests/**/*.test.ts',
      'src/**/*.test.tsx',
      'src/**/*.test.mjs',
      'packages/geo-toolkit/src/**/*.test.ts',
      'packages/geo-toolkit/src/**/*.test.mjs',
      // PGMaps' own lint rules and their allowlist.
      'scripts/eslint-plugin-pgmaps/**/*.test.mjs',
      'scripts/forestry/shimmer/*.test.ts',
      'scripts/photo-library-server/**/*.test.mjs',
      'scripts/colab/**/*.test.mjs',
    ],
  },
})

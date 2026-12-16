import { defineConfig } from '@playwright/test'
import os from 'node:os'
import path from 'node:path'

/**
 * The desktop app's end-to-end tests: Playwright drives the real Electron app (`_electron`), with
 * the Chromium sandbox on. Run as a normal user (Chromium refuses root without --no-sandbox, which
 * these tests do not pass); on Linux under a display (`xvfb-run -a`). They read LidarBC and
 * DataBC over the network.
 *
 *   npm --prefix apps/desktop run build && npm --prefix apps/desktop run test:e2e
 *
 * The app serves the built site from `dist/` (`npm run build:deploy` with `VITE_BASE_PATH=/`), or,
 * with `PGMAPS_DESKTOP_E2E_DEV=1`, loads the Vite dev server on 127.0.0.1:5173 (`--dev`).
 */
export default defineConfig({
  testDir: '.',
  testMatch: '*.spec.ts',
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  timeout: 600_000,
  expect: { timeout: 30_000 },
  reporter: 'line',
  // Outside the checkout: the run may be a different user from the one that owns it.
  outputDir: path.join(os.tmpdir(), 'pgmaps-desktop-e2e-results'),
})

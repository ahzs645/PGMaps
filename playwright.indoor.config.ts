import { defineConfig, devices } from '@playwright/test'
import base from './playwright.config'

/** Check the same campus with either engine, one software-rendered map at a time. */
export default defineConfig({
  ...base,
  webServer: process.env.PGMAPS_INDOOR_FIELD ? undefined : base.webServer,
  testMatch: ['indoor-field.spec.ts', 'indoor-journeys.spec.ts', 'indoor-maps.spec.ts', 'indoor-maps-public.spec.ts'],
  outputDir: 'test-results/indoor',
  workers: 1,
  use: { ...base.use, screenshot: 'only-on-failure' },
  projects: [
    { name: 'chromium', use: devices['Desktop Chrome'] },
    { name: 'webkit', use: { ...devices['Desktop Safari'], deviceScaleFactor: 1 } },
  ],
})

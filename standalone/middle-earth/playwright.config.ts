import { defineConfig } from '@playwright/test'

export default defineConfig({
  testDir: '.',
  testMatch: '*.spec.ts',
  workers: 1,
  timeout: 90_000,
  expect: { timeout: 12000 },
  outputDir: '../../test-results/middle-earth',
  webServer: {
    command: '../../node_modules/.bin/vite --host 127.0.0.1 --port 4319 --strictPort',
    url: 'http://127.0.0.1:4319',
    timeout: 60000,
  },
  use: {
    baseURL: 'http://127.0.0.1:4319',
    viewport: { width: 1280, height: 800 },
    contextOptions: { reducedMotion: 'reduce' },
    launchOptions: {
      executablePath: process.env.PGMAPS_PLAYWRIGHT_EXECUTABLE_PATH,
      args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--disable-accelerated-2d-canvas'],
    },
  },
})

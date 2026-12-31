/** Manual network test. Keep one Park service offline while a second service answers live. */
import { _electron, expect, test } from '@playwright/test'
import { mkdtemp, rm } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { BC_DATA_MAPPER_ORIGIN } from '../../../src/lib/desktop/contract'

test('Park assets read current public art and fall back to the saved playground data on an outage', async () => {
  const profile = await mkdtemp(path.join(os.tmpdir(), 'pgmaps-data-'))
  const app = await _electron.launch({
    executablePath: (await import('electron')).default as unknown as string,
    args: [
      path.resolve(__dirname, '..'),
      '--user-data-dir=' + profile,
      ...(process.env.PGMAPS_DESKTOP_E2E_DEV ? ['--dev'] : []),
      '--use-angle=swiftshader',
      '--enable-unsafe-swiftshader',
    ],
    timeout: 120000,
  })
  try {
    const page = await app.firstWindow()
    await page.waitForFunction(() => document.querySelector('#root')?.childElementCount, null, { timeout: 300000 })
    await page.waitForLoadState('load', { timeout: 180000 })
    await app.evaluate(({ session }) => {
      session.defaultSession.webRequest.onBeforeRequest(
        { urls: ['https://gishub.princegeorge.ca/*/Parks/FeatureServer/9/query*'] },
        (_details, done) => done({ cancel: true }),
      )
    })
    const capture = (name: string) =>
      page.waitForResponse((r) => r.url() === BC_DATA_MAPPER_ORIGIN + '/data/citypg/' + name + '.geojson', {
        timeout: 180000,
      })
    const art = capture('parks_public_art')
    const playground = capture('parks_playground_equipment')
    const route = new URL('/pgdata?tab=parks&layers=parkAssets', page.url())
    await page.goto(route.href, { waitUntil: 'domcontentloaded', timeout: 180000 })
    for (const [response, source] of [
      [await art, 'live'],
      [await playground, 'fallback'],
    ] as const) {
      expect(response.ok()).toBe(true)
      expect(await response.headerValue('x-pgmaps-source')).toBe(source)
      expect((await response.json()).features.length).toBeGreaterThan(0)
    }
  } finally {
    await app.close()
    await rm(profile, { recursive: true, force: true })
  }
})

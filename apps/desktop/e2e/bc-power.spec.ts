/** Manual network test. Drives the real Desktop source selector with a clean profile. */
import { _electron, expect, test } from '@playwright/test'
import { mkdtemp, rm } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { BC_DATA_MAPPER_ORIGIN } from '../../../src/lib/desktop/contract'

test('BC Power opens the saved layer before requesting the current public city inventory', async () => {
  const profile = await mkdtemp(path.join(os.tmpdir(), 'pgmaps-power-'))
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
    const url = new URL('/projects/bc-power', page.url()).href
    const saved = page.waitForResponse((r) => r.url().endsWith('/data/bc-power/pg-poles.geojson.gz'), {
      timeout: 180000,
    })
    await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 180000 })
    expect((await saved).ok()).toBe(true)
    const row = page.getByTestId('gallery-row-power-pg-poles')
    await row.getByRole('button', { name: /style and legend/ }).click()
    await row.locator('[data-select-trigger]').first().click()
    const current = page.waitForResponse((r) => r.url() === BC_DATA_MAPPER_ORIGIN + '/power/pg-poles', {
      timeout: 260000,
    })
    await page.getByRole('option', { name: /Current data via BCDataMapper/ }).click()
    const response = await current
    expect(response.ok()).toBe(true)
    const { features } = await response.json()
    expect(features.length).toBeGreaterThan(0)
    expect(features[0].geometry.type).toBe('Point')
    expect(features[0].properties).toHaveProperty('OBJECTID')
    expect(features[0].properties).not.toHaveProperty('ASSETOWNER')
  } finally {
    await app.close()
    await rm(profile, { recursive: true, force: true })
  }
})

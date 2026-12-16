/**
 * The road designer's LidarBC load in PGMaps Desktop, end to end: a block drawn near Prince George,
 * Load 1 m DEM → LidarBC, the desktop plan, Download and load, and the terrain that comes back. The
 * tiles land in this run's own profile, so the first load downloads and a second is served from the
 * cache without fetching again.
 */
import { _electron, expect, test, type ElectronApplication, type Page } from '@playwright/test'
import { mkdtemp, readdir, rm } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'

const desktop = path.resolve(__dirname, '..')
/** A planned block on LidarBC 1:2,500 ground south-west of Prince George. */
const CORNER: [number, number] = [-122.752, 53.879]

let app: ElectronApplication
let page: Page
let profile: string
const errors: string[] = []

test.beforeAll(async () => {
  profile = await mkdtemp(path.join(os.tmpdir(), 'pgmaps-desktop-e2e-'))
  app = await _electron.launch({
    executablePath: (await import('electron')).default as unknown as string,
    args: [
      desktop,
      `--user-data-dir=${profile}`,
      ...(process.env.PGMAPS_DESKTOP_E2E_DEV ? ['--dev'] : []),
      // MapLibre needs WebGL; a CI runner has no GPU.
      '--use-angle=swiftshader',
      '--enable-unsafe-swiftshader',
    ],
    timeout: 120_000,
  })
  page = await app.firstWindow()
  page.on('pageerror', (error) => errors.push(String(error)))
  await page.waitForFunction(() => document.querySelector('#root')?.childElementCount, null, { timeout: 300_000 })
})

test.afterAll(async () => {
  await app?.close()
  if (profile) await rm(profile, { recursive: true, force: true })
})

async function choose(page: Page, select: ReturnType<Page['getByRole']>, value: string) {
  await select.click()
  const list = page.getByRole('listbox').last()
  await list
    .locator(`[role="option"][data-value="${value}"]`)
    .or(list.getByRole('option', { name: value, exact: true }))
    .first()
    .click()
}

async function openLidarBc(page: Page) {
  const dialog = page.getByRole('dialog', { name: 'Load 1 m DEM', exact: true })
  if (!(await dialog.isVisible())) {
    await page
      .getByRole('button', { name: /Load 1 m DEM/ })
      .first()
      .click()
    await expect(dialog).toBeVisible()
  }
  await choose(page, dialog.getByRole('combobox', { name: 'Detailed DEM area' }), 'Test block')
  await dialog.getByRole('radio', { name: 'LidarBC', exact: true }).check()
  await expect(dialog.getByTestId('lidarbc-desktop-plan')).toBeVisible({ timeout: 120_000 })
  return dialog
}

test('Download and load fetches the planned LidarBC tiles, caches them and loads the area', async () => {
  expect(await page.evaluate(() => (window as { pgmapsDesktop?: { version: number } }).pgmapsDesktop?.version)).toBe(2)
  await page.evaluate(() => location.assign('/dev/forestry/road-design?interface=workbench&example=training'))
  await expect(page.getByTestId('road-map-ready')).toHaveAttribute('data-ready', 'true', { timeout: 300_000 })

  // A block and a road, imported as a person does.
  await page.getByRole('button', { name: 'Layers', exact: true }).last().click()
  const chooser = page.waitForEvent('filechooser')
  await page.getByRole('button', { name: 'Add files', exact: true }).click()
  const [lon, lat] = CORNER
  await (
    await chooser
  ).setFiles({
    name: 'pg.geojson',
    mimeType: 'application/geo+json',
    buffer: Buffer.from(
      JSON.stringify({
        type: 'FeatureCollection',
        features: [
          {
            type: 'Feature',
            properties: { name: 'Test block' },
            geometry: {
              type: 'Polygon',
              coordinates: [[CORNER, [lon + 0.002, lat], [lon + 0.002, lat + 0.0015], CORNER]],
            },
          },
          {
            type: 'Feature',
            properties: { name: 'Test road' },
            geometry: { type: 'LineString', coordinates: [CORNER, [lon + 0.003, lat + 0.0005]] },
          },
        ],
      }),
    ),
  })
  const imports = page.getByRole('dialog', { name: 'Import layers', exact: true })
  await choose(
    page,
    imports.getByRole('combobox', { name: 'Import role for pg.geojson/Polygons', exact: true }),
    'planned-block',
  )
  await choose(
    page,
    imports.getByRole('combobox', { name: 'Import role for pg.geojson/Lines', exact: true }),
    'proposed-road',
  )
  await imports.getByRole('button', { name: 'Import layers', exact: true }).click()

  // The desktop dialog: what LiDAR is for, the plan, and one button instead of the browser's steps.
  const dialog = await openLidarBc(page)
  await expect(dialog.getByTestId('lidarbc-purpose')).toContainText('stream crossings')
  const plan = (await dialog.getByTestId('lidarbc-desktop-plan').textContent()) ?? ''
  const tiles = Number(/fetches (\d+) tiles?/.exec(plan)?.[1])
  expect(tiles).toBeGreaterThan(0)
  expect(tiles).toBeLessThanOrEqual(12)
  await dialog.getByRole('button', { name: /^Download and load/ }).click()
  await expect(dialog).toBeHidden()
  const loaded = page.getByText(/LidarBC DEM loaded · [\d.]+% of the area has elevations/).first()
  await expect(loaded).toBeVisible({ timeout: 300_000 })
  const coverage = Number(/loaded · ([\d.]+)%/.exec((await loaded.textContent()) ?? '')?.[1])
  expect(coverage).toBeGreaterThan(90)
  await page.getByRole('tab', { name: 'Terrain', exact: true }).click()
  await expect(page.getByTestId('road-scenario-evidence')).toContainText('LidarBC')

  // The tiles are on disk under this run's profile, named by the SHA-256 of their URL.
  const cached = (await readdir(path.join(profile, 'lidarbc-tiles'))).filter((f) => /^[0-9a-f]{64}\.tif$/.test(f))
  expect(cached).toHaveLength(tiles)
  const summary = await page.evaluate(() =>
    (
      window as unknown as { pgmapsDesktop: { lidarBc: { cacheSummary(): Promise<{ files: number }> } } }
    ).pgmapsDesktop.lidarBc.cacheSummary(),
  )
  expect(summary.files).toBe(tiles)

  // A second load reads the cache: every tile reports it, and nothing new lands on disk.
  const states: string[] = []
  await page.exposeFunction('pgmapsE2eProgress', (state: string) => void states.push(state))
  await page.evaluate(() => {
    const bridge = (
      window as unknown as {
        pgmapsDesktop: { lidarBc: { onProgress(cb: (p: { state: string }) => void): () => void } }
      }
    ).pgmapsDesktop
    bridge.lidarBc.onProgress((p) =>
      (window as unknown as { pgmapsE2eProgress(s: string): void }).pgmapsE2eProgress(p.state),
    )
  })
  const again = await openLidarBc(page)
  await again.getByRole('button', { name: /^Download and load/ }).click()
  await expect(again).toBeHidden()
  await expect(page.getByText(/LidarBC DEM loaded/).first()).toBeVisible({ timeout: 120_000 })
  expect(states.filter((s) => s === 'cached')).toHaveLength(tiles)
  expect(states).not.toContain('downloading')
  expect((await readdir(path.join(profile, 'lidarbc-tiles'))).filter((f) => f.endsWith('.tif'))).toHaveLength(tiles)

  expect(errors).toEqual([])
})

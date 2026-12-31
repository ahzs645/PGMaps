import { expect, test, type Page } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { encode } from 'fast-png'
import { restorationLas } from '../fixtures/restoration'
import { writeGeoTiff } from '../../src/lib/geotiff/writeGeoTiff'

test.use({
  serviceWorkers: 'block',
  viewport: { width: 1440, height: 1000 },
  launchOptions: {
    ...(process.env.PGMAPS_PLAYWRIGHT_EXECUTABLE_PATH
      ? { executablePath: process.env.PGMAPS_PLAYWRIGHT_EXECUTABLE_PATH }
      : {}),
    args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--disable-gpu-sandbox'],
  },
})
test.setTimeout(120_000)
const blankPng = Buffer.from(
  encode({ width: 256, height: 256, channels: 4, data: new Uint8Array(256 * 256 * 4).fill(255) }),
)
async function open(page: Page) {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(String(e)))
  await page.route('https://tile.openstreetmap.org/**', (r) => r.fulfill({ contentType: 'image/png', body: blankPng }))
  await page.goto('/dev/lidar/data/')
  await expect(page.getByLabel('Import LiDAR or processed layers')).toBeAttached({ timeout: 60_000 })
  await expect(page.locator('.lidar-control-panel')).toBeAttached({ timeout: 60_000 })
  return errors
}
const imports = (page: Page) => page.getByLabel('Import LiDAR or processed layers')
const status = (page: Page) => page.locator('p[role="status"]').first()

test('places GeoKey-only LAS on the map through both the native and fallback readers', async ({ page }) => {
  await page.route('https://unpkg.com/**', (route) => route.abort())
  const errors = await open(page)
  page.on('console', (message) => {
    if (/Cannot fly to point cloud|Failed to setup coordinate transformation|invalid latitude/i.test(message.text()))
      errors.push(message.text())
  })
  // The same centre (512002 E, 5971002 N) falls six degrees apart in UTM zones 10N and 11N.
  async function check(name: string, bytes: Uint8Array, centre: RegExp) {
    await imports(page).setInputFiles({ name, mimeType: 'application/octet-stream', buffer: Buffer.from(bytes) })
    await expect(page.getByText(name + ' · 80 points · extra fields: none reported')).toBeVisible({ timeout: 45_000 })
    await expect(page.getByText(centre).first()).toBeVisible({ timeout: 15_000 })
  }
  await check('native.las', restorationLas(), /53\.8873\d° N, 122\.8174\d° W/)
  // LAS 1.3 adds an eight-byte waveform data offset to the LAS 1.2 header and uses loaders.gl.
  const legacy = restorationLas({ modern: false, epsg: 2955 })
  const fallback = new Uint8Array(legacy.length + 8)
  fallback.set(legacy.subarray(0, 227))
  fallback.set(legacy.subarray(227), 235)
  fallback[25] = 3
  const header = new DataView(fallback.buffer)
  header.setUint16(94, 235, true)
  header.setUint32(96, header.getUint32(96, true) + 8, true)
  await check('fallback.las', fallback, /53\.8873\d° N, 116\.8174\d° W/)
  await check('local.laz', await readFile('tests/fixtures/restoration-synthetic.laz'), /53\.8873\d° N, 122\.8174\d° W/)
  expect(errors).toEqual([])
})

test('uses band metadata for terrain confidence and sends only bare earth to Whitebox', async ({ page }) => {
  const errors = await open(page)
  const next = page.getByRole('button', { name: 'Open DEM in Terrain & watersheds' })
  const load = async (name: string, description: string, values: Float32Array | Uint8Array) => {
    const bytes = writeGeoTiff(
      {
        width: 8,
        height: 8,
        cellX: 1,
        cellY: 1,
        west: 512000,
        north: 5971000,
        epsg: 3157,
        values,
        description,
        unit: values instanceof Uint8Array ? 'class' : 'm',
      },
      { codec: 'deflate' },
    )
    await imports(page).setInputFiles({ name, mimeType: 'image/tiff', buffer: Buffer.from(bytes) })
    await expect(status(page)).toHaveText(name + ': imported.')
    await page.getByRole('button', { name, exact: true }).click()
  }
  await load('bare-earth.tif', 'CHM', new Float32Array(64).fill(9))
  await expect(page.getByText(/Canopy height above ground/)).toBeVisible()
  await expect(next).toHaveCount(0)
  await load(
    'cells.tif',
    'Terrain confidence. Ground classes',
    Uint8Array.from({ length: 64 }, (_, i) => 1 + (i % 3)),
  )
  for (const label of ['Measured', 'Interpolated', 'Missing'])
    await expect(page.getByText(label, { exact: true }).first()).toBeVisible()
  await expect(next).toHaveCount(0)
  await load(
    'rust.tif',
    'BEM',
    Float32Array.from({ length: 64 }, (_, i) => 300 - i),
  )
  await next.click()
  await expect(page).toHaveURL(/\/dev\/lidar\/terrain\/?\?source=import/)
  await expect(page.getByRole('button', { name: 'Run Whitebox' })).toBeEnabled({ timeout: 60_000 })
  await expect(page.getByText(/rust\.tif/).first()).toBeVisible()
  expect(errors).toEqual([])
})

test('GeoLibre panel exposes no unguarded file or URL loader', async ({ page }) => {
  const errors = await open(page)
  await page.getByRole('button', { name: 'GeoLibre · imported LiDAR' }).click()
  const panel = page.locator('.lidar-control-panel').first()
  await expect(panel).toHaveClass(/expanded/)
  await expect(panel.locator('.lidar-control-section').nth(1)).toBeVisible()
  await expect(panel.locator('input[type="file"]')).toHaveCount(1)
  await expect(panel.locator('input[type="file"]')).toBeHidden()
  await expect(panel.locator('.lidar-file-input-wrapper')).toBeHidden()
  await expect(panel.getByText('Load COPC or EPT from URL')).toBeHidden()
  for (const input of await panel.locator('input:visible').all())
    expect(await input.getAttribute('type')).not.toMatch(/^(file|url|text)$/)
  expect(errors).toEqual([])
})

test('imports a restoration GeoTIFF in a non-default CRS and restores the saved project', async ({ page }) => {
  const errors = await open(page)
  const tif = await page.evaluate(async () => {
    const { rasterGeoTiff } = await import('/src/features/lidar-restoration/outputs.ts')
    const raster = {
      west: 500000,
      north: 5985000,
      cellM: 1,
      width: 2,
      height: 2,
      values: Float32Array.from([1, 2, 3, NaN]),
    }
    const result = { epsg: 2955, verticalEpsg: null, rasters: new Proxy({}, { get: () => raster }) }
    return Array.from(new Uint8Array(rasterGeoTiff(result as never, 'slope' as never)))
  })
  await imports(page).setInputFiles({ name: 'slope-2955.tif', mimeType: 'image/tiff', buffer: Buffer.from(tif) })
  await expect(status(page)).toHaveText('slope-2955.tif: imported.')
  await expect(page.getByText('EPSG:2955', { exact: true })).toBeVisible()
  await imports(page).setInputFiles({
    name: 'flat.las',
    mimeType: 'application/octet-stream',
    buffer: Buffer.from(restorationLas()),
  })
  await expect(status(page)).toHaveText('flat.las: 80 points, bounded full-file load.')
  const download = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Save project' }).click()
  const project = await readFile((await (await download).path())!, 'utf8')
  expect(JSON.parse(project).layers.map((l: { crs: string }) => l.crs)).toEqual(['EPSG:2955'])
  await page.getByRole('button', { name: 'Clear session' }).click()
  await page
    .getByLabel('Restore LiDAR project')
    .setInputFiles({ name: 'p.pgmaps.json', mimeType: 'application/json', buffer: Buffer.from(project) })
  await expect(status(page)).toHaveText('Restored 1 processed layers; point sources require reattachment.')
  await expect(page.getByText('Reattach point sources: flat.las')).toBeVisible()
  expect(errors).toEqual([])
})

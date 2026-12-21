import { test, expect } from '@playwright/test'
import { writeGeoTiff } from '../../src/lib/geotiff/writeGeoTiff'
import { zipSync } from 'fflate'
import { writeShapefile } from '../../src/lib/gis/shapefile'

test.beforeEach(async ({ page }) => {
  test.setTimeout(90000)
  await page.setViewportSize({ width: 1380, height: 930 })
  await page.route(/^https:\/\//, (route) => route.abort())
  await page.goto('/explorer', { waitUntil: 'domcontentloaded' })
  await page.getByRole('button', { name: 'Field notes', exact: true }).first().click()
})

test('Save & next retains the template and clears the location, title and answers', async ({ page }) => {
  const button = (name: string) => page.getByRole('button', { name, exact: true }).first()
  await button('Point').click()
  const map = page.locator('.maplibregl-canvas').first()
  await expect(map).toHaveCSS('cursor', 'crosshair')
  await map.click({ position: { x: 310, y: 250 } })
  await page.getByLabel('Title', { exact: true }).fill('First site')
  await page.getByLabel('Field form', { exact: true }).click()
  await page.getByRole('option', { name: 'Site visit · v1' }).click()
  await page.getByLabel('Width (m)', { exact: true }).fill('2')
  await page.getByLabel('Depth (m)', { exact: true }).fill('4')
  await expect(page.getByText('8', { exact: true }).first()).toBeVisible()
  await button('Save & next').click()
  await expect(button('Save note')).toBeDisabled()
  await expect(page.getByLabel('Width (m)', { exact: true })).toHaveValue('')
  await expect(page.getByLabel('Title', { exact: true })).toHaveValue('')
  await map.click({ position: { x: 380, y: 240 } })
  await page.getByLabel('Inspect a saved record', { exact: true }).click()
  await page.getByRole('option', { name: /First site/ }).click()
  await button('Save note').click()
  const download = page.waitForEvent('download')
  await button('Download').click()
  const { readFile } = await import('node:fs/promises')
  const [child, parent] = JSON.parse(await readFile(await (await download).path(), 'utf8')).features
  expect(child.properties.submission.answers.parent).toBe(parent.id)
  expect(child.properties.submission.answers.width).toBeUndefined()
  expect(parent.properties.submission.answers.area).toBe(8)
  expect(parent.geometry.coordinates).not.toEqual(child.geometry.coordinates)
})
test('selects one zipped layer and checks a prepared GeoTIFF project', async ({ page }) => {
  const button = (name: string) => page.getByRole('button', { name, exact: true }).first()
  const files = (name: string) =>
    writeShapefile({
      name,
      type: 'point',
      fields: [{ name: 'VALUE', type: 'N', length: 4 }],
      features: [{ point: [-122.75, 53.914], attributes: { VALUE: 3 } }],
    })
  await page.locator('input[aria-label="Open field notes"]').setInputFiles({
    name: 'layers.zip',
    mimeType: 'application/zip',
    buffer: Buffer.from(zipSync({ ...files('East'), ...files('West') })),
  })
  await page.getByRole('checkbox', { name: /West/ }).uncheck()
  await button('Import selected layers').click()
  await expect(page.getByText('On this map · 1')).toBeVisible()
  await button('Project files').click()
  const check = async () => {
    await button('Check offline readiness').click()
    const dialog = page.getByRole('dialog').filter({ hasText: 'Switch maps' })
    const message = await dialog.innerText()
    await dialog.getByRole('button', { name: 'Done' }).click()
    return message
  }
  expect(await check()).toContain('Attach an offline map')
  await button('Offline maps · 0').click()
  const tiff = writeGeoTiff(
    {
      width: 256,
      height: 256,
      west: -122.76,
      north: 53.924,
      cellX: 0.00008,
      cellY: 0.00008,
      epsg: 4326,
      values: new Uint8Array(256 * 256).fill(136),
    },
    { codec: 'deflate' },
  )
  await page
    .locator('input[aria-label="Attach GeoTIFF"]')
    .setInputFiles({ name: 'grid.tif', mimeType: 'image/tiff', buffer: Buffer.from(tiff) })
  await button('Add map to project').click()
  expect(await check()).toContain('Project checks passed')
  const download = page.waitForEvent('download')
  await button('Download project').click()
  const file = await download
  expect(file.suggestedFilename()).toMatch(/\.pgmaps\.zip$/)
  await page.locator('input[aria-label="Open offline project"]').setInputFiles(await file.path())
  await button('Merge project').click()
  expect(await check()).toContain('Project checks passed')
})

test('prepares a sampled UTM elevation grid for offline Field and opens the downloaded project', async ({ page }) => {
  const button = (name: string) => page.getByRole('button', { name, exact: true }).first()
  await button('Project files').click()
  await button('Offline maps · 0').click()
  const size = 2560
  const values = new Int16Array(size * size).fill(700)
  values[0] = -9999
  values[1] = 734
  const image = writeGeoTiff(
    {
      width: size,
      height: size,
      west: 512000,
      north: 5971700,
      epsg: 3157,
      cellX: 1,
      cellY: 1,
      values,
      nodata: -9999,
      verticalEpsg: 6647,
    },
    { codec: 'deflate' },
  )
  await page
    .locator('input[aria-label="Attach GeoTIFF"]')
    .setInputFiles({ name: 'terrain.tif', mimeType: 'image/tiff', buffer: Buffer.from(image) })
  await expect(page.getByText(/terrain\.tif · 700\.0 – 734\.0 m · sampled/).first()).toBeVisible()
  await button('Add map to project').click()
  const download = page.waitForEvent('download')
  await button('Download project').click()
  const path = await (await download).path()
  const { readFile } = await import('node:fs/promises')
  const { unzipSync } = await import('fflate')
  const zip = unzipSync(await readFile(path))
  const meta = JSON.parse(new TextDecoder().decode(zip['maps.json']))
  expect(meta.version).toBe(4)
  expect(meta.list[0].grid).toMatchObject({ width: 2048, height: 2048, dx: 1.25, dy: 1.25, missing: 1 })
  const samples = new DataView(zip['0.f32'].buffer, zip['0.f32'].byteOffset)
  expect(samples.getFloat32(0, true)).toBeNaN()
  expect(samples.getFloat32(4, true)).toBe(734)
  await page.locator('input[aria-label="Open offline project"]').setInputFiles(path)
  await button('Merge project').click()
  await button('Offline maps · 1').click()
  await expect(page.getByText(/terrain\.tif · 700\.0 – 734\.0 m · sampled/).first()).toBeVisible()
})

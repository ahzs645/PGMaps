import { readFile } from 'node:fs/promises'
import { expect, test } from '@playwright/test'
import { strFromU8, unzipSync } from 'fflate'
import { writeGeoTiff } from '../../src/lib/geotiff/writeGeoTiff'

/** The browser runs the installed WASM. Only the basemap is stubbed. */
test('Whitebox keeps the outlet fixed, offers GIS files and allows a map pick for another run', async ({ page }) => {
  test.setTimeout(150000)
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  await page.route('https://basemaps.cartocdn.com/**', (route) =>
    route.fulfill({ json: { version: 8, sources: {}, layers: [] } }),
  )
  const dem = writeGeoTiff(
    {
      width: 64,
      height: 64,
      cellX: 2,
      cellY: 2,
      west: 516000,
      north: 5980000,
      epsg: 3157,
      nodata: NaN,
      values: Float32Array.from({ length: 4096 }, (_, i) => (i === 0 ? NaN : 300 - (i % 64) - 2 * Math.floor(i / 64))),
    },
    { codec: 'deflate' },
  )
  await page.goto('/dev/lidar/terrain/', { waitUntil: 'domcontentloaded' })
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  const east = page.getByLabel('Easting (m)', { exact: true })
  await page.getByLabel('DEM GeoTIFF', { exact: true }).setInputFiles({
    name: 'example.tif',
    mimeType: 'image/tiff',
    buffer: Buffer.from(dem),
  })
  await east.fill('516127')
  await expect(button('Run Whitebox')).toBeDisabled()
  await page.getByLabel('Northing (m)', { exact: true }).fill('5979873')
  await button('Run Whitebox').click()
  await expect(button('Download GIS package')).toBeVisible({ timeout: 60000 })
  await expect(page.getByText(/watershed touches the grid edge and missing ground/)).toBeVisible()
  const download = page.waitForEvent('download')
  await button('Download GIS package').click()
  const zip = unzipSync(await readFile(await (await download).path()))
  const log = JSON.parse(strFromU8(zip['run.json']))
  expect(log.steps).toHaveLength(11)
  expect(log.drainage.hypsometry[0]).toMatchObject({ cells: 4095, areaHa: 1.638 })
  expect(strFromU8(zip['hypsometry.csv'])).toContain('area_at_or_above_ha')
  expect(log.drainage).toMatchObject({
    outletProjected: [516127, 5979873],
    cells: 4095,
    thresholdCells: 2500,
    truncated: true,
  })
  await button('Graphs').click()
  for (const name of ['Histogram', 'Stream threshold', 'Watershed area by elevation', 'Upstream profile'])
    await expect(page.locator('[data-figure-menu="' + name + ' figure"]')).toBeVisible()
  await button('Results').click()
  await expect(page.getByText('Basin boundary', { exact: true })).toBeVisible()
  await button('Streams, watershed and outlet').click()
  await expect(page.getByText('Basin boundary', { exact: true })).toHaveCount(0)
  await page.getByRole('combobox', { name: /Terrain layer/ }).click()
  await page.getByRole('option', { name: 'D8 flow direction', exact: true }).click()
  await expect(page.getByRole('group', { name: 'D8 flow direction legend' })).toBeVisible()
  await page.locator('.maplibregl-canvas').first().click()
  await button('Use as outlet').click()
  await expect(east).not.toHaveValue('516127')
  await expect(east).not.toHaveValue('')
  await button('Run Whitebox').click()
  await button('Cancel').click()
  await expect(button('Run Whitebox')).toBeEnabled()
  await expect(button('Download GIS package')).toHaveCount(0)
  // The proposed channel is in the last cell. Keep the typed point until the user explicitly accepts.
  await east.fill('516123')
  await page.getByLabel('Northing (m)', { exact: true }).fill('5979877')
  await button('Run Whitebox').click()
  await expect(page.getByText(/This suggestion is 1.0 m from the grid edge/)).toBeVisible({ timeout: 60000 })
  await expect(page.getByText('516123, 5979877', { exact: true })).toBeVisible()
  await button('Try 516127, 5979873').click()
  await expect(east).toHaveValue('516127')
  expect(errors).toEqual([])
})

import { pathToFileURL } from 'node:url'
import { readFile } from 'node:fs/promises'
import { expect, test } from '@playwright/test'
import { writeGeoTiff } from '../../src/lib/geotiff/writeGeoTiff'
import { restorationLas } from '../fixtures/restoration'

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
test.setTimeout(180_000)

test('imported grids and a point cloud save as a web page that can be compared and measured', async ({
  page,
  context,
}, info) => {
  await page.goto('/dev/lidar/data/')
  const input = page.getByLabel('Import LiDAR or processed layers')
  await expect(input).toBeAttached({ timeout: 60_000 })
  await expect(page.locator('.lidar-control-panel')).toBeAttached({ timeout: 60_000 })
  // Two 40 m by 40 m canopy models a metre apart, round the fixture's returns.
  const files = await page.evaluate(async () => {
    const { geoTiff } = await import(/* @vite-ignore */ '/src/lib/mapHtml/viewer/grids.js')
    const native = { epsg: 3157, bounds: [511982, 5970982, 512022, 5971022] }
    return [3, 4].map((height) =>
      Array.from(
        new Uint8Array(
          geoTiff({
            ...{ width: 40, height: 40, native },
            values: Float32Array.from({ length: 1600 }, (_, i) => height + (i % 40) / 10),
          }),
        ),
      ),
    )
  })
  const status = page.locator('p[role="status"]').first()
  for (const [i, bytes] of files.entries()) {
    const name = `chm-${i + 1}.tif`
    await input.setInputFiles({ name, mimeType: 'image/tiff', buffer: Buffer.from(bytes) })
    await expect(status).toHaveText(`${name}: imported.`)
  }
  await input.setInputFiles({
    name: 'ground-confidence.tif',
    mimeType: 'image/tiff',
    buffer: Buffer.from(
      writeGeoTiff(
        {
          west: 511982,
          north: 5971022,
          width: 40,
          height: 40,
          epsg: 3157,
          cellX: 1,
          cellY: 1,
          description: 'Terrain confidence. Ground classes',
          unit: 'class',
          nodata: 0,
          values: Uint8Array.from({ length: 1600 }, (_, i) => 1 + (i % 3)),
        },
        { codec: 'deflate' },
      ),
    ),
  })
  await expect(status).toHaveText('ground-confidence.tif: imported.')
  await input.setInputFiles({
    ...{ name: 'flat.las', mimeType: 'application/octet-stream' },
    buffer: Buffer.from(restorationLas()),
  })
  await expect(status).toHaveText('flat.las: 80 points, bounded full-file load.')

  await page.getByTestId('map-status-save-html').first().click()
  const dialog = page.getByTestId('map-save-html')
  await expect(dialog.getByRole('textbox', { name: /^Name of/ })).toHaveCount(4, { timeout: 30_000 })
  const [download] = await Promise.all([
    page.waitForEvent('download', { timeout: 60_000 }),
    dialog.getByRole('button', { name: 'Download' }).click(),
  ])
  const file = info.outputPath('lidar.html')
  await download.saveAs(file)

  const saved = await context.newPage()
  const errors: string[] = []
  saved.on('pageerror', (error) => errors.push(error.message))
  // Managed browsers may disable file: navigation. Exercise the same downloaded document in memory there.
  if (process.env.PGMAPS_E2E_HTML_IN_MEMORY === '1') {
    info.annotations.push({ type: 'HTML viewer', description: 'Downloaded bytes loaded in memory' })
    await saved.setContent(await readFile(file, 'utf8'))
  } else await saved.goto(pathToFileURL(file).href)
  await expect(saved.locator('.layer')).toHaveCount(4, { timeout: 30_000 })
  await expect(saved.locator('#figures')).toContainText('m²')
  for (const label of ['Measured', 'Interpolated', 'Missing'])
    await expect(saved.locator('#figures')).toContainText(label)

  await saved.getByRole('button', { name: 'Compare two layers' }).click()
  await saved.getByLabel('Layer on the first map').selectOption({ label: 'chm-1' })
  await saved.getByLabel('Layer on the second map').selectOption({ label: 'chm-2' })
  await saved.getByRole('button', { name: 'Difference' }).click()
  await expect(saved.locator('#figures')).toContainText('chm-2 less chm-1')
  await expect(saved.locator('#figures')).toContainText('1,600 cells compared')
  await expect(saved.locator('#figures')).toContainText(/Mean \+1(\.0+)? m/)
  await saved.getByRole('button', { name: 'Stop comparing' }).first().click()

  await saved.locator('button[aria-label*="easure"]').first().click()
  await saved.mouse.click(560, 480)
  await saved.mouse.click(880, 520)
  await expect(saved.locator('.profile')).toContainText('Height above ground, m')
  expect(errors).toEqual([])
})

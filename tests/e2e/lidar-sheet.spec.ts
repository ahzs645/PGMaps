import { expect, test, type Page } from '@playwright/test'
import { writeArrayBuffer } from 'geotiff'
import { choose } from './styled-select'

test.use({
  serviceWorkers: 'block',
  viewport: { width: 1260, height: 830 },
  launchOptions: {
    ...(process.env.PGMAPS_PLAYWRIGHT_EXECUTABLE_PATH
      ? { executablePath: process.env.PGMAPS_PLAYWRIGHT_EXECUTABLE_PATH }
      : {}),
    args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--disable-gpu-compositing'],
  },
})
test.setTimeout(120_000)

const capture = '2024-07-15'
const name = 'private-flight.tif'

// BC core 4-12 starts at E 511650, N 5971600. Place 4 × 3 uniquely coloured
// pixels 20 m east and 20 m south of the north-west corner of its 50 m square.
function orthophoto() {
  const rgb = Array.from({ length: 12 }, (_, i) => [10 + i, 70 + i, 190 + i]).flat()
  const data = writeArrayBuffer(rgb, {
    width: 4,
    height: 3,
    GTModelTypeGeoKey: 1,
    GTRasterTypeGeoKey: 1,
    ProjectedCSTypeGeoKey: 3157,
    ModelPixelScale: [2, 2, 0],
    ModelTiepoint: [0, 0, 0, 511670, 5971630, 0],
    PhotometricInterpretation: 2,
    SamplesPerPixel: 3,
  })
  return { name, mimeType: 'image/tiff', buffer: Buffer.from(data) }
}

// Top camera, zoom 1. The scene fits the core into 90% of the shorter axis.
async function pick(page: Page, east: number, south: number) {
  const canvas = page.locator('[aria-label="Interactive scene"] canvas')
  const box = await canvas.boundingBox()
  if (!box) throw Error('Missing point scene')
  const scale = (Math.min(box.width, box.height) * 0.9) / 50
  await canvas.click({
    position: { x: box.width / 2 + (east - 25) * scale, y: box.height / 2 + (south - 25) * scale },
  })
}

test('picks registered orthophoto and terrain cells, skips gaps and shares only the public core', async ({
  page,
  baseURL,
}) => {
  const url = new URL('/dev/lidar/explorer/#plot=4-12&find=1&q=orthophoto', baseURL)
  const unexpected: string[] = []
  // Only local application modules and the packaged core can load. No uploads or live basemaps.
  await page.routeWebSocket('**/*', () => {})
  await page.route('**/*', (route) => {
    const request = route.request()
    const target = new URL(request.url())
    const privateInput = target.href.includes(name) || target.href.includes(capture)
    if (request.method() !== 'GET' || target.origin !== url.origin || privateInput) {
      unexpected.push(request.method() + ' ' + request.resourceType())
      return route.abort()
    }
    return route.continue()
  })
  await page.goto(url.href, { waitUntil: 'domcontentloaded' })
  const dialog = page.getByRole('dialog')
  await expect(dialog.getByLabel('Search views and measurements')).toHaveValue('orthophoto', { timeout: 60_000 })
  await dialog.getByRole('button', { name: /Local orthophoto/ }).click()
  await expect(dialog).toContainText('EPSG:3157')
  const date = dialog.getByLabel('Image capture date')
  await expect(date).toBeDisabled()
  await dialog.getByLabel('Orthophoto GeoTIFF').setInputFiles(orthophoto())
  await expect(dialog.getByLabel('North-up orthophoto preview')).toBeVisible()
  await expect(date).toHaveValue('')
  await date.fill(capture)
  await expect(dialog).toContainText('2 days after LiDAR')
  await dialog.getByRole('button', { name: 'Show in 3D' }).click()
  const button = (label: string) => page.getByRole('button', { name: label, exact: true })
  await expect(page.getByText('Flat sheet · 12 cells', { exact: true })).toBeVisible()
  await choose(page.getByLabel('Camera view', { exact: true }), 'Top')
  await button('Hide points').click()
  const selection = page.getByLabel('Scene selection')
  const inspection = page.getByRole('region', { name: 'Sheet inspection' })
  await pick(page, 25, 21)
  await expect(selection).toHaveText('Local orthophoto. Row 1 · Column 3. RGB 12, 72, 192.')
  await expect(inspection).toContainText('East 511,675 m · North 5,971,629 m')
  await expect(inspection).toContainText('Reported ' + capture + ' · 2 days after LiDAR')
  await button('Share view').click()
  const link = new URL(await page.getByRole('textbox', { name: 'View link' }).inputValue())
  const settings = new URLSearchParams(link.hash.slice(1))
  expect(link.origin + link.pathname + link.search).toBe(url.origin + url.pathname)
  expect(settings.get('plot')).toBe('4-12')
  expect(settings.get('el')).toBe('90')
  const shared = decodeURIComponent(link.hash)
  expect(shared).not.toContain(name)
  expect(shared).not.toContain(capture)
  expect(shared).not.toMatch(/sheet|noPoints|orthophoto|private-flight|:\/|blob:|data:/i)
  await page.keyboard.press('Escape')

  // The list is already open beside a wide scene. Its button is out of reach until the dialog is gone.
  await expect(button('Scene layers')).toHaveAttribute('aria-expanded', 'true')
  await button('Show Ground elevation · shaded').click()
  await pick(page, 25.5, 25.5)
  await expect(selection).toHaveText('Ground elevation. Row 26 · Column 26. 794.42 m CGVD2013.')
  // A click just inside the empty cell must miss even beside a measured neighbour.
  await pick(page, 3.82, 27.5)
  await expect(selection).toBeEmpty()
  await expect(inspection).toHaveCount(0)
  await pick(page, 4.5, 27.5)
  await expect(selection).toHaveText('Ground elevation. Row 28 · Column 5. 793.81 m CGVD2013.')
  await page.keyboard.press('Escape')
  await expect(selection).toBeEmpty()
  expect(unexpected).toEqual([])
})

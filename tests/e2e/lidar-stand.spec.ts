import { expect, test, type Page } from '@playwright/test'

// The stand map over the published products: `npm run lidar:fetch-analysis` puts them in a fresh checkout.
test.use({
  serviceWorkers: 'block',
  viewport: { width: 1440, height: 900 },
  launchOptions: {
    ...(process.env.PGMAPS_PLAYWRIGHT_EXECUTABLE_PATH
      ? { executablePath: process.env.PGMAPS_PLAYWRIGHT_EXECUTABLE_PATH }
      : {}),
    args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--disable-gpu-compositing'],
  },
})
test.setTimeout(120_000)

const list = (page: Page) => page.getByTestId('lidar-map-layers')
const eye = (page: Page, action: 'Show' | 'Hide', name: string) =>
  list(page).getByRole('button', { name: `${action} ${name}`, exact: true })
const view = (page: Page) => page.getByRole('combobox', { name: 'Stand map view' })

async function open(page: Page, path: string) {
  await page.route('https://basemaps.cartocdn.com/**', (route) =>
    route.fulfill({ json: { version: 8, sources: {}, layers: [] } }),
  )
  await page.goto(path, { waitUntil: 'domcontentloaded' })
  await expect(page.getByRole('heading', { name: 'Stand map', exact: true })).toBeVisible({ timeout: 60_000 })
}

test('layers from two views stay on together, through another view and a plot in 3D and back', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  await open(page, '/dev/lidar/stand/')
  await page.getByRole('button', { name: 'Choose layers', exact: true }).click()
  await eye(page, 'Show', 'Tree crowns').click()
  await eye(page, 'Show', 'Edges & interior').click()

  await view(page).click()
  await page.getByRole('option', { name: 'Species', exact: true }).click()
  await expect(page).toHaveURL(/\/dev\/lidar\/species\//)
  for (const name of ['Tree crowns', 'Edges & interior', 'Leading species'])
    await expect(eye(page, 'Hide', name)).toBeVisible()
  // The list turns the open view's own analysis off too, and the kept ones are still explained.
  await eye(page, 'Hide', 'Leading species').click()
  const legend = page.getByLabel('Processed surface legend')
  await expect(legend).toContainText('Tree crowns')
  await expect(legend).not.toContainText('Leading')

  await page.getByRole('tab', { name: 'Map', exact: true }).click()
  await expect(page).toHaveURL(/[?&]at=/)
  const from = page.url()
  await page.getByRole('button', { name: '4-12', exact: true }).click()
  await expect(page).toHaveURL(/\/dev\/lidar\/explorer\/#plot=4-12$/)
  await page.getByRole('button', { name: 'Stand map', exact: true }).click({ timeout: 60_000 })
  await expect(page).toHaveURL(from)
  await expect(eye(page, 'Hide', 'Tree crowns')).toBeVisible({ timeout: 60_000 })
  expect(errors).toEqual([])
})

test('a plot’s outline opens it in 3D', async ({ page }) => {
  await open(page, '/dev/lidar/stand/?at=-122.8223625,53.8929478,17.5,0,0')
  const canvas = page.locator('[data-lidar-map] .maplibregl-canvas').first()
  const popup = page.getByRole('button', { name: 'Open in 3D', exact: true })
  // 25 m west of the plot's middle, in the map's 512 px tiles.
  const edge = 25 / ((40_075_016.7 * Math.cos((53.893 * Math.PI) / 180)) / (512 * 2 ** 17.5))
  await expect(async () => {
    const box = (await canvas.boundingBox())!
    await page.mouse.click(box.x + box.width / 2 - edge, box.y + box.height / 2)
    await expect(popup).toBeVisible({ timeout: 2_000 })
  }).toPass({ timeout: 60_000 })
  await popup.click()
  await expect(page).toHaveURL(/#plot=4-12$/)
})

test('every page that became a view still opens at its own address', async ({ page }) => {
  await open(page, '/dev/lidar/canopy/')
  for (const [id, label] of [
    ['canopy', 'Canopy'],
    ['trees', 'Trees'],
    ['forestry', 'Forestry'],
    ['species', 'Species'],
    ['buildings', 'Buildings'],
    ['transects', 'Transects'],
  ]) {
    await page.goto(`/dev/lidar/${id}/`, { waitUntil: 'domcontentloaded' })
    await expect(view(page)).toContainText(label, { timeout: 60_000 })
  }
})

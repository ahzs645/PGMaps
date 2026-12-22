import { expect, test, type Page } from '@playwright/test'

test.use({
  launchOptions: {
    executablePath: process.env.PGMAPS_PLAYWRIGHT_EXECUTABLE_PATH,
    args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
  },
})

const park = (name: string, x: number) => ({
  type: 'Feature',
  properties: { Unit_Nm: name, GIS_Acres: 90000 },
  geometry: {
    type: 'Polygon',
    coordinates: [
      [
        [x, 38],
        [x + 0.5, 38],
        [x + 0.5, 38.5],
        [x, 38.5],
        [x, 38],
      ],
    ],
  },
})

async function open(page: Page) {
  // A bare basemap and the parks answer: everything else outside is off.
  await page.route(/^https:/, (route) => route.abort())
  await page.route(/^https:\/\/basemaps\.cartocdn\.com\//, (route) =>
    route.fulfill({ json: { version: 8, sources: {}, layers: [] }, headers: { 'access-control-allow-origin': '*' } }),
  )
  await page.route(/^https:\/\/services\.arcgis\.com\//, (route) =>
    route.fulfill({
      headers: { 'access-control-allow-origin': '*' },
      json: {
        type: 'FeatureCollection',
        features: [park('Zion National Park', -113), park('Arches National Park', -110)],
      },
    }),
  )
  await page.goto('/dev/ask-map')
  await expect(page.getByRole('button', { name: 'Zoom in' })).toBeVisible()
}

const question = 'What are all the national parks in Utah?'

test('an example types itself in, is answered, and is lettered on the map', async ({ page }) => {
  await open(page)
  await page.getByRole('button', { name: question }).click()
  await expect(page.locator('.ask-answer')).toContainText('Utah has 2 national parks')
  await expect(page).toHaveURL(/ask=What/)
  const arches = page.getByRole('button', { name: 'A: Arches National Park' })
  await expect(arches).toBeVisible()
  await expect(page.getByRole('button', { name: 'B: Zion National Park' })).toBeVisible()

  await page.locator('.ask-chip').first().hover()
  await expect(arches).toHaveAttribute('data-lit', 'true')

  await page.getByRole('button', { name: 'Dock the panel' }).click()
  await expect(page.locator('.ask-map')).toHaveAttribute('data-layout', 'docked')

  await page.getByRole('button', { name: 'Clear annotations' }).click()
  await expect(arches).toHaveCount(0)
  await expect(page.locator('.ask-chip').first()).toBeDisabled()

  await page.getByRole('button', { name: 'End the conversation' }).click()
  await expect(page.locator('.ask-turn')).toHaveCount(0)
  await expect(page).not.toHaveURL(/ask=/)
})

test('a source that is down is said in words, and the next question still works', async ({ page }) => {
  await open(page)
  const box = page.getByRole('textbox', { name: 'Ask the map' })
  await box.fill('is there any construction in BC?')
  await box.press('Enter')
  await expect(page.locator('.ask-answer')).toContainText('DriveBC did not answer')
  await box.fill(question)
  await box.press('Enter')
  await expect(page.locator('.ask-answer').last()).toContainText('Utah has 2 national parks')
})

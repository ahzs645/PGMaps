import { choose } from './styled-select'
import { expect, test, type Page } from '@playwright/test'

// Use an actual Pages build (including write-spa-fallback.mjs), without a
// sibling checkout, private drawings or Vite development middleware.
test.skip(process.env.PGMAPS_INDOOR_PUBLIC !== '1', 'Targets a static PGMaps deployment')
test.setTimeout(90000)
// The maps need WebGL, which the shared configuration leaves out when a browser path is given.
test.use({
  launchOptions: {
    executablePath: process.env.PGMAPS_PLAYWRIGHT_EXECUTABLE_PATH,
    args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--disable-gpu-sandbox'],
  },
})

/** The rooms of a floor are drawn on the map and have replaced the buildings' roofs. */
async function showsInside(page: Page, storey: string) {
  const map = page.getByTestId('unbc-city-map')
  await expect(map).toHaveAttribute('data-inside', 'true', { timeout: 25000 })
  await expect(map).toHaveAttribute('data-storey', storey)
  await expect(map).toHaveAttribute('data-covered', 'true', { timeout: 25000 })
}

test('the Dev Library opens the public visitor and can replay an indoor route', async ({ page }) => {
  const requested: string[] = []
  page.on('request', (req) => requested.push(new URL(req.url()).pathname))
  await page.goto('/dev/')
  await page.getByRole('link', { name: 'Open UNBC indoor map' }).click()
  await expect(page.getByTestId('unbc-city-map')).toBeVisible({ timeout: 30000 })
  await expect(page.getByRole('button', { name: /^Floor · / })).toHaveText('Campus')
  const scene = page.locator('.scene-viewport')
  await expect(scene).toHaveAttribute('data-status', 'ready', { timeout: 30000 })
  expect(requested.filter((path) => path.includes('/unbc-visitor/') && path.endsWith('.bin'))).toHaveLength(2)
  expect(requested.some((path) => path.includes('route.worker'))).toBe(false)
  await page.getByText('Try 08-155 → 10-1060', { exact: true }).click()
  await expect(page.getByText(/^30.1 m · 5 steps/)).toBeVisible()
  await page.getByRole('button', { name: 'Follow steps' }).click()
  await page.getByRole('button', { name: 'Next step' }).click()
  const response = await page.reload()
  expect(response?.status()).toBe(200)
  await expect(page.getByRole('group', { name: 'Journey steps' })).toContainText('Step 2 of 5', { timeout: 30000 })
  expect(requested.some((path) => path.includes('/unbc-visitor/') && path.includes('route.worker'))).toBe(true)
  expect(requested.some((path) => path.includes('__indoor'))).toBe(false)
})

test('the published map offers directions without requesting review files', async ({ page }) => {
  const requests: string[] = []
  page.on('request', (req) => requests.push(req.url()))
  await page.goto('/dev/indoor-maps/?view=directions')
  await expect(page.getByRole('textbox', { name: 'Starting point' })).toBeVisible()
  await page.getByRole('button', { name: /14 · Northern Sport Centre/ }).click()
  await expect(page.getByRole('button', { name: 'From Bookstore' })).toBeVisible()
  await page.getByRole('button', { name: 'Explore interior' }).click()
  await showsInside(page, '14-2')
  await page.getByRole('button', { name: /^Floor · / }).click()
  await page.getByRole('menuitemradio', { name: 'Upper level' }).click()
  await showsInside(page, '14-3')
  await expect(page.getByText('Review floor plans')).toHaveCount(0)
  await page.goto('/dev/indoor-maps/?view=efl&review=1')
  await showsInside(page, '11-1')
  await page.getByRole('button', { name: /^Floor · / }).click()
  await page.getByRole('menuitemradio', { name: 'Level 2' }).click()
  await showsInside(page, '11-2')
  expect(requests.filter((url) => /__indoor|campus-interiors|sport-plans|\.dwg/i.test(url))).toEqual([])
})

test('a phone can follow the elevator to the second floor from a directions link', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  const response = await page.goto('/dev/indoor-maps/?from=10-1000&to=10-2000&profile=nosteps&instruction=1')
  expect(response?.status()).toBe(200)
  const steps = page.getByRole('group', { name: 'Journey steps' })
  await expect(steps).toBeVisible({ timeout: 30000 })
  const next = page.getByRole('button', { name: 'Next step' })
  for (let step = 0; step < 10 && (await next.count()); step++) await next.click()
  await expect(steps).toContainText('Floor 2')
  await showsInside(page, '2')
})

test('walk from campus to the track, use the elevator, then replay the last step on a phone', async ({ page }) => {
  await page.goto('/dev/indoor-maps/?from=07-240&to=14-304&lift=1')
  await expect(page.getByRole('button', { name: /Check in at reception · 14-206/ })).toBeVisible({ timeout: 30000 })
  await page.getByRole('button', { name: /Take the lobby elevator to Upper/ }).click()
  await showsInside(page, '14-3')
  await page.setViewportSize({ width: 390, height: 844 })
  await page.getByRole('button', { name: 'Next step' }).click()
  await showsInside(page, '14-3')
  await expect(page).toHaveURL(/lift=1.*instruction=/)
  await page.reload()
  await expect(page.getByRole('group', { name: 'Journey steps' })).toContainText('Training track', { timeout: 30000 })
  await showsInside(page, '14-3')
})

test('the lab stair connects the upper corridor to L16 and the bus shelter', async ({ page }) => {
  await page.goto('/dev/indoor-maps/?from=11-201&to=P01')
  await page.getByRole('button', { name: /Take the lab stair to Level 1/ }).click({ timeout: 30000 })
  await showsInside(page, '11-1')
  await page.getByRole('button', { name: 'Next step' }).click()
  await showsInside(page, '11-1')
  await page.getByRole('button', { name: 'Next step' }).click()
  await expect(page.getByRole('group', { name: 'Journey steps' })).toContainText('From the lab lobby to L16')
  await expect(page.getByTestId('unbc-city-map')).toBeVisible()
  await page.goto('/dev/indoor-maps/?from=11-121&to=11-201&profile=nosteps')
  await expect(page.getByText(/No stair-free connection/)).toBeVisible({ timeout: 30000 })
})

test('an indoor-only trip can switch between stairs and the elevator', async ({ page }) => {
  await page.goto('/dev/indoor-maps/?from=14-206&to=14-304&instruction=2')
  const steps = page.getByRole('group', { name: 'Journey steps' })
  await expect(steps).toContainText('central stair', { timeout: 30000 })
  await choose(page.getByRole('combobox', { name: 'Route profile' }), 'nosteps')
  await page.getByRole('button', { name: /Take the lobby elevator to Upper/ }).click()
  await expect(steps).toContainText('lobby elevator')
})

test('a trip between the two interiors keeps both outdoor legs and their floor transitions', async ({ page }) => {
  await page.goto('/dev/indoor-maps/?from=14-304&to=11-201&lift=1')
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  await expect(button('First walk')).toBeVisible({ timeout: 30000 })
  await expect(button('Through building')).toBeVisible()
  await expect(button('Last walk')).toBeVisible()
  await button('View indoor approach at 14-200').click()
  const steps = page.getByRole('group', { name: 'Journey steps' })
  await expect(steps).toContainText('Exit to the campus path')
  await button('Next step').click()
  await expect(steps).toContainText('Leave the Sport Centre at 14-200')
  await button('Route overview').click()
  await button('View indoor approach at 11-121').click()
  await expect(steps).toContainText('Enter only with permission')
  await showsInside(page, '11-1')
})

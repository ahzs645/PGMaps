import { expect, test } from '@playwright/test'

// Use an actual Pages build (including write-spa-fallback.mjs), without a
// sibling checkout, private drawings or Vite development middleware.
test.skip(process.env.PGMAPS_INDOOR_PUBLIC !== '1', 'Targets a static PGMaps deployment')
test.setTimeout(90000)

test('the Dev Library opens the public visitor and can replay an indoor route', async ({ page }) => {
  const requested: string[] = []
  page.on('request', (req) => requested.push(new URL(req.url()).pathname))
  await page.goto('/dev/')
  await page.getByRole('link', { name: 'Open UNBC indoor map' }).click()
  const scene = page.locator('.scene-viewport')
  await expect(scene).toHaveAttribute('data-status', 'ready', { timeout: 30000 })
  expect(requested.filter((path) => path.endsWith('.bin'))).toHaveLength(2)
  expect(requested.some((path) => path.includes('route.worker'))).toBe(false)
  await page.getByText('Try 08-155 → 10-1060', { exact: true }).click()
  await expect(page.getByText(/^30.1 m · 5 steps/)).toBeVisible()
  await page.getByRole('button', { name: 'Follow steps' }).click()
  await page.getByRole('button', { name: 'Next step' }).click()
  const response = await page.reload()
  expect(response?.status()).toBe(200)
  await expect(page.getByRole('group', { name: 'Journey steps' })).toContainText('2 / 5', { timeout: 30000 })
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
  await expect(page.getByText('Explore interior')).toHaveCount(0)
  await expect(page.getByText('Review floor plans')).toHaveCount(0)
  await page.goto('/dev/indoor-maps/?view=efl')
  await expect(page.getByText(/Directions end on the L16 path/)).toBeVisible()
  expect(requests.filter((url) => /__indoor|campus-interiors|sport-plans|\.dwg/i.test(url))).toEqual([])
})

test('a phone can follow the elevator to the second floor from a directions link', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  const response = await page.goto('/dev/indoor-maps/?from=10-1000&to=10-2000&profile=nosteps&instruction=1')
  expect(response?.status()).toBe(200)
  const steps = page.getByRole('group', { name: 'Journey steps' })
  await expect(steps).toBeVisible({ timeout: 30000 })
  const next = page.getByRole('button', { name: 'Next step' })
  for (let step = 0; step < 10 && (await next.isEnabled()); step++) await next.click()
  await expect(steps).toContainText('Floor 2')
  await expect(page.locator('.scene-viewport')).toHaveAttribute('data-floor', '2')
  await expect(page.locator('.scene-viewport')).toHaveAttribute('data-status', 'ready')
})

import { expect, test } from '@playwright/test'
import { encode } from 'fast-png'

test.use({
  serviceWorkers: 'block',
  contextOptions: { reducedMotion: 'reduce' },
  deviceScaleFactor: 0.5,
  viewport: { width: 1100, height: 720 },
})

test('compare the BC canopy baseline and loss years without requesting detail pixels', async ({ page }) => {
  test.setTimeout(150_000)
  const flat = Buffer.from(
    encode({ width: 256, height: 256, channels: 3, data: new Uint8Array(256 * 256 * 3).fill(128) }),
  )
  await page.route('**/elevation-tiles-prod/terrarium/**', (route) =>
    route.fulfill({ contentType: 'image/png', body: flat }),
  )
  let detailRequests = 0
  let reads = 0
  await page.route('https://storage.googleapis.com/earthenginepartners-hansen/**', (route) => {
    detailRequests++
    return route.fulfill({ status: 503 })
  })
  page.on('request', (request) => {
    if (request.resourceType() === 'fetch' && /\/canopy-loss(?:-[^/]+)?\.json$/.test(new URL(request.url()).pathname))
      reads++
  })
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  await page.goto('/dev/corridor?view=forests&mode=loss&scale=bc', { waitUntil: 'domcontentloaded' })
  const controls = page.getByRole('region', { name: 'Satellite tree cover' })
  await expect(button('BC overview')).toBeVisible({ timeout: 90_000 })
  await expect(controls.getByText('≈ 67,157,500 ha')).toBeVisible()
  await expect(controls.getByText('≈ 12,346,000 ha')).toBeVisible()
  const plot = page.getByRole('slider', { name: /Annual BC tree cover loss/ })
  const date = page.getByRole('slider', { name: 'History year' })
  await expect(plot).toBeVisible()
  await expect(page.locator('.rc-crosshair')).toContainText(/km cell/, { timeout: 60_000 })
  await button('2000 canopy').click()
  await expect(date).toHaveAttribute('aria-valuenow', '2000')
  await expect(page.locator('.rc-crosshair')).toContainText(/above 30% canopy/)
  await expect(controls.getByText(/BC loss through/)).toHaveCount(0)
  await button('Peak · 2023').click()
  await expect(date).toHaveAttribute('aria-valuenow', '2023')
  await expect(page.getByText('BC loss in 2023 · ≈ 1,356,300 ha')).toBeVisible()
  await plot.press('Home')
  await plot.press('ArrowRight')
  await plot.press('Enter')
  await expect(date).toHaveAttribute('aria-valuenow', '2001')
  await expect(page.getByText('BC loss in 2001 · ≈ 209,100 ha')).toBeVisible()
  await button('Through 2025').click()
  await expect(date).toHaveAttribute('aria-valuenow', '2025')
  await page.setViewportSize({ width: 390, height: 760 })
  await expect(controls).toBeVisible()
  expect(await controls.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true)
  expect(detailRequests).toBe(0)
  expect(reads).toBe(1)
  await button('Local pixels').click()
  await expect.poll(() => detailRequests, { timeout: 30_000 }).toBeGreaterThan(0)
  await button('BC overview').click()
  await expect(page.locator('.rc-crosshair')).toContainText(/km cell/, { timeout: 30_000 })
  await expect(page).toHaveURL(/scale=bc/)
  expect(reads).toBe(1)
})
